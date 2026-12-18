import { createConnection } from 'node:net';
import { acceptTag } from './tag.js';

const MAX_LINE_BYTES = 1024;
const RECONNECT_MS = 1000;

async function receiveTags(socket, plc) {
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
      try {
        const { status, body } = await acceptTag(plc, payload);
        if (!socket.destroyed) socket.write(JSON.stringify({ status, ...body }) + '\n');
      } catch (error) {
        console.error(`RFID socket: ${error.message}`);
        if (!socket.destroyed) socket.write('{"status":500,"written":false,"message":"Internal server error"}\n');
      }
    }
  }
}

export function startRfidSocket(path, plc) {
  let socket;
  let retry;
  let stopped = false;
  let lastError;

  function connect() {
    socket = createConnection(path);
    socket.once('connect', () => { lastError = undefined; });
    void receiveTags(socket, plc).catch(error => {
      if (!stopped && error.message !== lastError) {
        console.warn(`RFID socket: ${error.message}`);
        lastError = error.message;
      }
    }).finally(() => {
      socket.destroy();
      if (!stopped) retry = setTimeout(connect, RECONNECT_MS);
    });
  }

  connect();
  return () => {
    stopped = true;
    clearTimeout(retry);
    socket.destroy();
  };
}
