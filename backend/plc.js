import { setTimeout as delay } from 'node:timers/promises';
import snap7 from 'snap7-node-addon-api';

const MAX_PENDING_COMMANDS = 8;
const CONFIRM_PAGE = 7;
const CONFIRMATIONS = 3;
const CONFIRM_PULSE_MS = 100;
const CLOSE_PAGE = 2;
const CLOSE_BIT = 8;
const CLOSE_LEASE_MS = 400;
const PIN_PAGE = 3;
const PIN_LENGTH = 3;
const KEY_PHASE_MS = 100;
const HIGH = Buffer.of(1);
const LOW = Buffer.of(0);

export function decodeState(buffer) {
  if (buffer.length < 20) throw new Error('Stato PLC incompleto');
  return {
    lang: buffer.readInt16BE(0),
    page: buffer.readInt16BE(2),
    card: buffer.readInt16BE(4),
    uid: buffer.toString('hex', 6, 14).toUpperCase(),
    closeMesg: buffer.readInt16BE(14),
    errorMesg: buffer.readInt16BE(16),
    successMesg: buffer.readInt16BE(18),
  };
}

export function startPlc(config) {
  const client = new snap7.S7Client();
  const controller = new AbortController();
  const { signal } = controller;
  const staleMs = Math.max(3000, config.pollMs * 2);
  let sample = null;
  let failed = false;
  let queue = Promise.resolve();
  let pendingCommands = 0;
  let confirmationStep = null;
  let pinStep = null;
  let keyReleasePending = config.keyOffset !== undefined;
  let closeHold = null;
  let closeTimer;
  let closeReleasePending = config.bitsOffset !== undefined;
  const releasedIds = new Set();

  function status() {
    if (failed || (sample && performance.now() - sample.time >= staleMs)) return 'offline';
    return sample ? 'online' : 'waiting';
  }

  function enqueue(operation) {
    const result = queue.then(operation);
    queue = result.catch(() => {});
    return result;
  }

  async function fail(error) {
    if (!failed) console.warn(`PLC: ${error.message}`);
    failed = true;
    stopCloseHold();
    if (client.connected) {
      try {
        await client.disconnect();
      } catch (disconnectError) {
        console.warn(`PLC, disconnessione: ${disconnectError.message}`);
      }
    }
  }

  async function readState() {
    const buffer = await client.dbRead(config.db, config.offset, config.amount);
    const values = decodeState(buffer);
    const previous = sample?.values;
    if (values.page !== CONFIRM_PAGE) {
      confirmationStep = null;
    } else if (previous && (previous.page !== CONFIRM_PAGE || previous.uid !== values.uid)) {
      confirmationStep = 0;
    }
    if (values.page !== PIN_PAGE) {
      pinStep = null;
    } else if (previous && (previous.page !== PIN_PAGE || previous.uid !== values.uid)) {
      pinStep = 0;
    }
    sample = { values, time: performance.now(), lastSuccessAt: new Date().toISOString() };
    if (closeHold && (values.page !== CLOSE_PAGE || values.uid !== closeHold.uid)) stopCloseHold();
  }

  function writeBit(bit, value) {
    return client.writeArea(snap7.Area.DB, config.db, config.bitsOffset * 8 + bit, snap7.WordLen.Bit, value);
  }

  function rememberRelease(id) {
    releasedIds.add(id);
    if (releasedIds.size > 32) releasedIds.delete(releasedIds.values().next().value);
  }

  function stopCloseHold() {
    if (!closeHold) return;
    clearTimeout(closeTimer);
    rememberRelease(closeHold.id);
    closeHold = null;
    closeReleasePending = true;
  }

  async function clearCloseBit() {
    if (!closeReleasePending) return;
    await writeBit(CLOSE_BIT, LOW);
    closeReleasePending = false;
  }

  async function releaseKey(digit = 0) {
    if (!keyReleasePending) return;
    await client.dbWrite(config.db, config.keyOffset, Buffer.of(digit));
    keyReleasePending = false;
  }

  function queueCloseRelease() {
    return enqueue(async () => {
      if (!client.connected) return 'unavailable';
      try {
        await clearCloseBit();
        return 'written';
      } catch (error) {
        await fail(error);
        return 'unavailable';
      }
    });
  }

  function renewCloseHold() {
    clearTimeout(closeTimer);
    closeHold.expiresAt = performance.now() + CLOSE_LEASE_MS;
    closeTimer = setTimeout(() => {
      stopCloseHold();
      void queueCloseRelease();
    }, CLOSE_LEASE_MS);
  }

  async function command(operation) {
    if (signal.aborted || status() !== 'online' || pendingCommands >= MAX_PENDING_COMMANDS) {
      return 'unavailable';
    }

    pendingCommands++;
    try {
      return await enqueue(async () => {
        if (signal.aborted || status() !== 'online' || !client.connected) return 'unavailable';
        try {
          return await operation();
        } catch (error) {
          await fail(error);
          return 'unavailable';
        }
      });
    } finally {
      pendingCommands--;
    }
  }

  async function poll() {
    try {
      if (failed || !client.connected) await client.connectTo(config.ip, config.rack, config.slot);
      if (closeHold && performance.now() >= closeHold.expiresAt) stopCloseHold();
      await clearCloseBit();
      await releaseKey();
      if (config.bitsOffset !== undefined) {
        await writeBit(0, HIGH);
      }
      await readState();
      await clearCloseBit();
      failed = false;
    } catch (error) {
      await fail(error);
    }
  }

  async function run() {
    try {
      while (!signal.aborted) {
        await enqueue(poll);
        if (!signal.aborted) await delay(failed ? 1000 : config.pollMs, undefined, { signal });
      }
    } catch (error) {
      if (!signal.aborted || error.name !== 'AbortError') throw error;
    } finally {
      stopCloseHold();
      await queue;
      if (client.connected) {
        try {
          await clearCloseBit();
          await releaseKey();
        } finally {
          await client.disconnect();
        }
      }
    }
  }

  const running = run();

  return {
    getState() {
      return {
        status: status(),
        values: sample?.values ?? null,
        lastSuccessAt: sample?.lastSuccessAt ?? null,
        confirmationStep,
        pinStep,
      };
    },
    async writeTag(uid, data) {
      if (config.uidOffset === undefined || (data && config.dataOffset === undefined)) return 'unavailable';

      return command(async () => {
        const previous = await client.dbRead(config.db, config.uidOffset, uid.length);
        if (previous.length !== uid.length) throw new Error('UID PLC incompleto');
        if (previous.some(byte => byte !== 0)) return 'busy';

        // Il PLC considera pronto il tag quando compare un UID diverso da zero.
        if (data) await client.dbWrite(config.db, config.dataOffset, data);
        await client.dbWrite(config.db, config.uidOffset, uid);
        return 'written';
      });
    },
    async answerConfirmation({ answer, step, uid }) {
      if (config.bitsOffset === undefined) return 'unavailable';

      return command(async () => {
        await readState();
        if (sample.values.page !== CONFIRM_PAGE || sample.values.uid !== uid
            || confirmationStep === CONFIRMATIONS
            || (answer && (confirmationStep === null || step !== confirmationStep))) {
          return 'stale';
        }

        const bit = answer ? 7 : 6;
        const nextStep = answer ? confirmationStep + 1 : CONFIRMATIONS;
        try {
          try {
            await writeBit(bit, HIGH);
            await delay(CONFIRM_PULSE_MS);
          } finally {
            await writeBit(bit, LOW);
          }
        } catch (error) {
          // The PLC may have counted the pulse even if its response was lost.
          confirmationStep = null;
          throw error;
        }
        confirmationStep = nextStep;
        return { confirmationStep };
      });
    },
    async controlClose({ action, id, uid }) {
      if (config.bitsOffset === undefined) return 'unavailable';

      if (action === 'release') {
        // A release can arrive before its press on a separate HTTP connection.
        rememberRelease(id);
        if (closeHold?.id !== id) return 'written';
        stopCloseHold();
        return queueCloseRelease();
      }

      if (action === 'hold') {
        if (signal.aborted || closeHold?.id !== id || closeHold.uid !== uid
            || performance.now() >= closeHold.expiresAt || status() !== 'online') {
          return 'stale';
        }
        renewCloseHold();
        return 'written';
      }

      return command(async () => {
        if (closeHold || releasedIds.has(id)) return 'stale';
        await readState();
        if (signal.aborted || releasedIds.has(id)
            || sample.values.page !== CLOSE_PAGE || sample.values.uid !== uid) {
          return 'stale';
        }

        await clearCloseBit();
        if (signal.aborted || releasedIds.has(id)) return 'stale';
        const hold = { id, uid };
        closeHold = hold;
        renewCloseHold();
        await writeBit(CLOSE_BIT, HIGH);
        return closeHold === hold ? 'written' : 'stale';
      });
    },
    async pressKey({ key, step, uid, cancelled }) {
      if (config.keyOffset === undefined) return 'unavailable';

      return command(async () => {
        if (cancelled()) return 'stale';
        await readState();
        if (signal.aborted || cancelled() || sample.values.page !== PIN_PAGE || sample.values.uid !== uid
            || pinStep === null || step !== pinStep || pinStep >= PIN_LENGTH) {
          return 'stale';
        }

        const digit = Number.parseInt(key, 16);
        try {
          keyReleasePending = true;
          try {
            await client.dbWrite(config.db, config.keyOffset, Buffer.of(0x10 | digit));
            await delay(KEY_PHASE_MS);
          } finally {
            await releaseKey(digit);
          }
          // Leave time for the PLC to see the low phase before the next key.
          await delay(KEY_PHASE_MS);
        } catch (error) {
          pinStep = null;
          throw error;
        }
        pinStep++;
        return { pinStep };
      });
    },
    close() {
      controller.abort();
      return running;
    },
  };
}
