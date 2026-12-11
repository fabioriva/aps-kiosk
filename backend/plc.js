import { setTimeout as delay } from 'node:timers/promises';
import snap7 from 'snap7-node-addon-api';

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

  async function run() {
    try {
      while (!signal.aborted) {
        try {
          if (!client.connected) await client.connectTo(config.ip, config.rack, config.slot);
          const buffer = await client.dbRead(config.db, config.offset, config.amount);
          sample = { values: decodeState(buffer), time: performance.now(), lastSuccessAt: new Date().toISOString() };
          failed = false;
        } catch (error) {
          if (!failed) console.warn(`PLC: ${error.message}`);
          failed = true;
          if (client.connected) await client.disconnect();
        }
        if (!signal.aborted) await delay(failed ? 1000 : config.pollMs, undefined, { signal });
      }
    } catch (error) {
      if (!signal.aborted || error.name !== 'AbortError') throw error;
    } finally {
      if (client.connected) await client.disconnect();
    }
  }

  const running = run();

  return {
    getState() {
      const status = failed || (sample && performance.now() - sample.time >= staleMs)
        ? 'offline' : sample ? 'online' : 'waiting';
      return {
        status,
        values: sample?.values ?? null,
        lastSuccessAt: sample?.lastSuccessAt ?? null,
      };
    },
    close() {
      controller.abort();
      return running;
    },
  };
}
