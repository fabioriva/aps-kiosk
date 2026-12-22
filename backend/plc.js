import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import snap7 from 'snap7-node-addon-api';

const MAX_PENDING_COMMANDS = 8;
const FACE_ACCEPT_MS = 3000;
const ZERO_UID = '0000000000000000';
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
  let pageStep = null;
  let faceAttempt;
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

  async function updateFaceAttempt(values) {
    if (!faceAttempt) return;
    const awaitingTag = values.page === 0 || values.page === 1;
    const sameCard = values.uid === ZERO_UID && values.card === faceAttempt.card;
    if (faceAttempt.accepted) {
      if (awaitingTag || !sameCard) faceAttempt = undefined;
    } else if (!awaitingTag && sameCard) {
      faceAttempt.accepted = true;
    } else if (values.page === 1 && values.uid === ZERO_UID && values.card === 0
        && performance.now() >= faceAttempt.expiresAt) {
      // Clear only the pending data written by this attempt.
      const data = await client.dbRead(config.db, config.dataOffset, faceAttempt.data.length);
      if (data.equals(faceAttempt.data)) {
        await client.dbWrite(config.db, config.dataOffset, Buffer.alloc(data.length));
      }
      faceAttempt = undefined;
    }
  }

  function matchesAccess(values, uid, faceAttemptId) {
    if (values.uid !== uid) return false;
    if (uid !== ZERO_UID || !config.faceAccess) return true;
    return faceAttempt?.accepted && faceAttempt.id === faceAttemptId && faceAttempt.card === values.card;
  }

  async function readState() {
    const buffer = await client.dbRead(config.db, config.offset, config.amount);
    const values = decodeState(buffer);
    const previous = sample?.values;
    const previousFaceId = sample?.faceAttemptId;
    await updateFaceAttempt(values);
    const faceAttemptId = faceAttempt?.accepted ? faceAttempt.id : null;
    if (values.page !== previous?.page || values.uid !== previous?.uid || faceAttemptId !== previousFaceId) {
      pageStep = previous && (values.page === CONFIRM_PAGE || values.page === PIN_PAGE) ? 0 : null;
    }
    sample = { values, faceAttemptId, time: performance.now(), lastSuccessAt: new Date().toISOString() };
    if (closeHold && (values.page !== CLOSE_PAGE || !matchesAccess(values, closeHold.uid, closeHold.faceAttemptId))) {
      stopCloseHold();
    }
  }

  async function isCurrentPage(page, uid, faceAttemptId) {
    await readState();
    return sample.values.page === page && matchesAccess(sample.values, uid, faceAttemptId);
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
    return enqueue(() => {
      if (!client.connected) return 'unavailable';
      return executeCommand(async () => {
        await clearCloseBit();
        return 'written';
      });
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

  async function executeCommand(operation) {
    try {
      return await operation();
    } catch (error) {
      await fail(error);
      return 'unavailable';
    }
  }

  async function command(operation) {
    if (signal.aborted || status() !== 'online' || pendingCommands >= MAX_PENDING_COMMANDS) {
      return 'unavailable';
    }

    pendingCommands++;
    try {
      return await enqueue(() => {
        if (signal.aborted || status() !== 'online' || !client.connected) return 'unavailable';
        return executeCommand(operation);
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
    lastReadTime() {
      return sample?.time ?? -Infinity;
    },
    getState() {
      const values = sample?.values ?? null;
      return {
        status: status(),
        values,
        faceAttemptId: sample?.faceAttemptId ?? null,
        lastSuccessAt: sample?.lastSuccessAt ?? null,
        confirmationStep: values?.page === CONFIRM_PAGE ? pageStep : null,
        pinStep: values?.page === PIN_PAGE ? pageStep : null,
      };
    },
    async writeTag(uid, data, requestSignal) {
      const face = uid.toString('hex') === ZERO_UID;
      if (config.uidOffset === undefined || (data && config.dataOffset === undefined)
          || (face && (!config.faceAccess || data?.length !== 4))) return 'unavailable';

      return command(async () => {
        if (requestSignal?.aborted) return 'unavailable';
        if (faceAttempt) return 'busy';
        const previous = await client.dbRead(config.db, config.uidOffset, uid.length);
        if (previous.length !== uid.length) throw new Error('UID PLC incompleto');
        if (previous.some(byte => byte !== 0)) return 'busy';

        if (face) {
          await readState();
          if (requestSignal?.aborted) return 'unavailable';
          const { page, uid, card } = sample.values;
          if (page !== 1 || uid !== ZERO_UID || card !== 0) return 'busy';
          faceAttempt = {
            id: randomUUID(), data, card: data.readInt16BE(2),
            expiresAt: performance.now() + FACE_ACCEPT_MS, accepted: false,
          };
        }

        // I dati precedono l'UID anche quando l'UID facciale rimane a zero.
        if (data) await client.dbWrite(config.db, config.dataOffset, data);
        await client.dbWrite(config.db, config.uidOffset, uid);
        return 'written';
      });
    },
    async answerConfirmation({ answer, step, uid, faceAttemptId }) {
      if (config.bitsOffset === undefined) return 'unavailable';

      return command(async () => {
        if (!await isCurrentPage(CONFIRM_PAGE, uid, faceAttemptId) || pageStep === CONFIRMATIONS
            || (answer && (pageStep === null || step !== pageStep))) {
          return 'stale';
        }

        const bit = answer ? 7 : 6;
        const nextStep = answer ? pageStep + 1 : CONFIRMATIONS;
        try {
          try {
            await writeBit(bit, HIGH);
            await delay(CONFIRM_PULSE_MS);
          } finally {
            await writeBit(bit, LOW);
          }
        } catch (error) {
          // The PLC may have counted the pulse even if its response was lost.
          pageStep = null;
          throw error;
        }
        pageStep = nextStep;
        return { confirmationStep: pageStep };
      });
    },
    async controlClose({ action, id, uid, faceAttemptId }) {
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
            || closeHold.faceAttemptId !== faceAttemptId || performance.now() >= closeHold.expiresAt || status() !== 'online') {
          return 'stale';
        }
        renewCloseHold();
        return 'written';
      }

      return command(async () => {
        if (closeHold || releasedIds.has(id)) return 'stale';
        const current = await isCurrentPage(CLOSE_PAGE, uid, faceAttemptId);
        if (signal.aborted || releasedIds.has(id) || !current) {
          return 'stale';
        }

        await clearCloseBit();
        if (signal.aborted || releasedIds.has(id)) return 'stale';
        const hold = { id, uid, faceAttemptId };
        closeHold = hold;
        renewCloseHold();
        await writeBit(CLOSE_BIT, HIGH);
        return closeHold === hold ? 'written' : 'stale';
      });
    },
    async pressKey({ key, step, uid, faceAttemptId, cancelled }) {
      if (config.keyOffset === undefined) return 'unavailable';

      return command(async () => {
        if (cancelled()) return 'stale';
        const current = await isCurrentPage(PIN_PAGE, uid, faceAttemptId);
        if (signal.aborted || cancelled() || !current
            || pageStep === null || step !== pageStep || pageStep >= PIN_LENGTH) {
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
          pageStep = null;
          throw error;
        }
        pageStep++;
        return { pinStep: pageStep };
      });
    },
    close() {
      controller.abort();
      return running;
    },
  };
}
