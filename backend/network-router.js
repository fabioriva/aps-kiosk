import { randomUUID, timingSafeEqual } from 'node:crypto';
import express from 'express';
import { parseNetworkSettings, readNetwork, readNetworkProfile, tryNetwork } from './network.js';

const CONFIRM_MS = 30000;
const MAX_PIN_FAILURES = 5;
const PIN_LOCK_MS = 60000;

export function createNetworkRouter({ networkEdit, networkInterface, networkPin }, plc) {
  const router = express.Router();
  const json = express.json({ limit: '2kb' });
  let saving = false;
  let pending;
  let pinFailures = 0;
  let lockedUntil = 0;

  function pageActive() {
    const { status, values } = plc.getState();
    return status === 'online' && values?.page === 11;
  }

  function localViewAvailable() {
    const { status, values } = plc.getState();
    return status !== 'online' || values?.page === 1;
  }

  function fromKiosk(request) {
    return ['localhost', '127.0.0.1'].includes(request.hostname)
      && request.get('X-APS-Network') === '1';
  }

  function pinStatus(request) {
    if (!networkPin || !fromKiosk(request)) return 403;
    const now = performance.now();
    if (now < lockedUntil) return 429;

    const pin = request.get('X-APS-Network-PIN') ?? '';
    if (/^\d{3}$/.test(pin) && timingSafeEqual(Buffer.from(pin), Buffer.from(networkPin))) {
      pinFailures = 0;
      return 200;
    }
    if (++pinFailures < MAX_PIN_FAILURES) return 401;
    pinFailures = 0;
    lockedUntil = now + PIN_LOCK_MS;
    return 429;
  }

  async function finishTrial(save) {
    const { timer, commit, rollback } = pending;
    clearTimeout(timer);
    pending = undefined;
    saving = true;
    try {
      if (!save) {
        await rollback();
        return 204;
      }
      try {
        await commit();
        return 204;
      } catch (error) {
        console.warn(`Salvataggio Ethernet: ${error.message}`);
        await rollback();
        return 422;
      }
    } catch (error) {
      console.warn(`Ripristino Ethernet: ${error.message}`);
      return 503;
    } finally {
      saving = false;
    }
  }

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/', async (request, response) => {
    const localView = request.query.view === 'local';
    if (!(localView ? localViewAvailable() : pageActive())) return response.sendStatus(409);
    if (localView) {
      const status = pinStatus(request);
      if (status !== 200) return response.sendStatus(status);
    }
    try {
      const network = await readNetwork(networkInterface);
      if (networkEdit && !saving && !pending && (!localView || localViewAvailable())) {
        try {
          network.settings = (await readNetworkProfile(networkInterface)).settings;
        } catch (error) {
          console.warn(`Profilo Ethernet: ${error.message}`);
          network.settings = null;
        }
      }
      return response.json(network);
    } catch (error) {
      console.warn(`NetworkManager: ${error.message}`);
      return response.sendStatus(503);
    }
  });

  router.put('/', json, async (request, response) => {
    if (!networkEdit || !fromKiosk(request)) return response.sendStatus(403);

    const localView = request.query.view === 'local';
    const stillCurrent = localView ? localViewAvailable : pageActive;
    if (!stillCurrent() || saving || pending) return response.sendStatus(409);
    if (localView) {
      const status = pinStatus(request);
      if (status !== 200) return response.sendStatus(status);
    }

    const settings = parseNetworkSettings(request.body);
    if (!settings) return response.sendStatus(400);

    saving = true;
    try {
      const profile = await readNetworkProfile(networkInterface);
      if (!stillCurrent() || profile.uuid !== settings.uuid) return response.sendStatus(409);
      const result = await tryNetwork(networkInterface, profile, settings, stillCurrent,
        localView ? undefined : plc.lastReadTime);
      if (!result) return response.sendStatus(422);
      if (!localView) return response.sendStatus(204);

      const id = randomUUID();
      pending = {
        id, commit: result.commit, rollback: result.rollback,
        deadline: performance.now() + CONFIRM_MS,
        timer: setTimeout(() => { void finishTrial(false); }, CONFIRM_MS),
      };
      return response.status(202).json({ id, expiresInMs: CONFIRM_MS, network: result.network });
    } catch (error) {
      console.warn(`Configurazione Ethernet: ${error.message}`);
      return response.sendStatus(503);
    } finally {
      saving = false;
    }
  });

  router.post('/trial/:id', json, async (request, response) => {
    if (!networkEdit || !fromKiosk(request)) return response.sendStatus(403);
    const { save } = request.body ?? {};
    if (typeof save !== 'boolean') return response.sendStatus(400);
    if (pending?.id !== request.params.id || saving) return response.sendStatus(409);
    if (performance.now() >= pending.deadline) return response.sendStatus(409);
    if (save) {
      const status = pinStatus(request);
      if (status !== 200) return response.sendStatus(status);
    }
    return response.sendStatus(await finishTrial(save));
  });

  return router;
}
