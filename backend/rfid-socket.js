import { createConnection } from 'node:net';
import { acceptTag, isTagUid } from './tag.js';

const MAX_LINE_BYTES = 1024;
const RECONNECT_MS = 1000;
const CARD_WAIT_MS = 15000;
const RESULT_WAIT_MS = 4000;

async function receiveMessages(socket, handle) {
  let remaining = '';
  socket.setEncoding('utf8');

  for await (const chunk of socket) {
    const lines = (remaining + chunk).split('\n');
    remaining = lines.pop();
    if (Buffer.byteLength(remaining) > MAX_LINE_BYTES) throw new Error('RFID message too long');

    for (const line of lines) {
      if (Buffer.byteLength(line) > MAX_LINE_BYTES) throw new Error('RFID message too long');
      if (socket.destroyed) return;

      let payload;
      try {
        payload = JSON.parse(line);
      } catch {
        socket.write('{"status":400,"written":false,"message":"Invalid JSON"}\n');
        continue;
      }
      const result = await handle(payload);
      if (!socket.destroyed) socket.write(JSON.stringify(result) + '\n');
    }
  }
}

function inspectBlock(block) {
  if (typeof block !== 'string' || !/^[0-9A-F]{18}$/.test(block)) return { result: 'unreadable' };
  if (!block.startsWith('C9')) return { result: 'blank' };

  const code = Buffer.from(block.slice(2), 'hex').toString('latin1');
  const match = /^F(\d{2})(\d{4})E$/.exec(code);
  if (!match) return { result: 'damaged' };
  return { result: 'formatted', parkId: match[1], tagNr: match[2] };
}

export function startRfidSocket(path, plc, canUseReader) {
  let socket;
  let retry;
  let stopped = false;
  let connected = false;
  let lastError;
  let pending;

  function finish(outcome) {
    if (!pending) return;
    const { timeout, resolve, signal, cancel } = pending;
    pending = undefined;
    clearTimeout(timeout);
    signal.removeEventListener('abort', cancel);
    resolve(typeof outcome === 'string' ? { result: outcome } : outcome);
  }

  async function handle(payload) {
    if (typeof payload?.initialized === 'boolean') {
      if (!pending?.sent || !pending.command.initialize) return { status: 409 };
      finish(payload.initialized ? 'written' : 'unverified');
      return { status: 200 };
    }

    if (Object.hasOwn(payload ?? {}, 'block')) {
      if (!pending?.sent || !pending.command.inspect) return { status: 409 };
      finish(inspectBlock(payload.block));
      return { status: 200 };
    }

    const candidate = Object.hasOwn(payload ?? {}, 'candidateUid');
    const uid = candidate ? payload.candidateUid : payload?.uid;
    if (pending?.sent) return { status: 409 };
    if (pending) {
      if (!canUseReader()) {
        finish('conflict');
        return { status: 409 };
      } else if (isTagUid(uid)) {
        pending.sent = true;
        clearTimeout(pending.timeout);
        pending.timeout = setTimeout(() => {
          finish(pending.command.inspect ? 'unreadable' : 'unverified');
          socket.destroy();
        }, RESULT_WAIT_MS);
        return pending.command;
      }
    }

    if (candidate) return { status: isTagUid(uid) ? 204 : 400 };

    try {
      const { status, body } = await acceptTag(plc, payload);
      return { status, ...body };
    } catch (error) {
      console.error(`RFID socket: ${error.message}`);
      return { status: 500, written: false, message: 'Internal server error' };
    }
  }

  function connect() {
    socket = createConnection(path);
    socket.once('connect', () => {
      connected = true;
      lastError = undefined;
    });
    void receiveMessages(socket, handle).catch(error => {
      if (!stopped && error.message !== lastError) {
        console.warn(`RFID socket: ${error.message}`);
        lastError = error.message;
      }
    }).finally(() => {
      connected = false;
      finish(pending?.sent && pending.command.initialize ? 'unverified' : 'unavailable');
      socket.destroy();
      if (!stopped) retry = setTimeout(connect, RECONNECT_MS);
    });
  }

  connect();
  return {
    request(command, signal) {
      if (pending || !canUseReader()) return { result: 'conflict' };
      if (!connected || socket.destroyed || signal.aborted) return { result: 'unavailable' };

      return new Promise(resolve => {
        const cancel = () => {
          if (!pending.sent) finish('unavailable');
        };
        pending = {
          command, signal, resolve, cancel,
          timeout: setTimeout(() => finish('timeout'), CARD_WAIT_MS),
          sent: false,
        };
        signal.addEventListener('abort', cancel, { once: true });
      });
    },
    stop() {
      stopped = true;
      clearTimeout(retry);
      socket.destroy();
    },
  };
}
