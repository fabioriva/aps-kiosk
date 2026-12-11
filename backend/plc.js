import { setTimeout as delay } from 'node:timers/promises';
import snap7 from 'snap7-node-addon-api';

const MAX_PENDING_TAGS = 8;
const HEARTBEAT = Buffer.of(1);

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
  let pendingTags = 0;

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
    if (client.connected) {
      try {
        await client.disconnect();
      } catch (disconnectError) {
        console.warn(`PLC, disconnessione: ${disconnectError.message}`);
      }
    }
  }

  async function poll() {
    try {
      if (failed || !client.connected) await client.connectTo(config.ip, config.rack, config.slot);
      if (config.bitsOffset !== undefined) {
        await client.writeArea(snap7.Area.DB, config.db, config.bitsOffset * 8, snap7.WordLen.Bit, HEARTBEAT);
      }
      const buffer = await client.dbRead(config.db, config.offset, config.amount);
      sample = { values: decodeState(buffer), time: performance.now(), lastSuccessAt: new Date().toISOString() };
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
      await queue;
      if (client.connected) await client.disconnect();
    }
  }

  const running = run();

  return {
    getState() {
      return {
        status: status(),
        values: sample?.values ?? null,
        lastSuccessAt: sample?.lastSuccessAt ?? null,
      };
    },
    async writeTag(uid, data) {
      if (config.uidOffset === undefined || (data && config.dataOffset === undefined)
          || signal.aborted || status() !== 'online' || pendingTags >= MAX_PENDING_TAGS) {
        return 'unavailable';
      }

      pendingTags++;
      try {
        return await enqueue(async () => {
          if (signal.aborted || status() !== 'online' || !client.connected) return 'unavailable';
          try {
            const previous = await client.dbRead(config.db, config.uidOffset, uid.length);
            if (previous.length !== uid.length) throw new Error('UID PLC incompleto');
            if (previous.some(byte => byte !== 0)) return 'busy';

            // Il PLC considera pronto il tag quando compare un UID diverso da zero.
            if (data) await client.dbWrite(config.db, config.dataOffset, data);
            await client.dbWrite(config.db, config.uidOffset, uid);
            return 'written';
          } catch (error) {
            await fail(error);
            return 'unavailable';
          }
        });
      } finally {
        pendingTags--;
      }
    },
    close() {
      controller.abort();
      return running;
    },
  };
}
