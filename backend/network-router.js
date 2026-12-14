import express from 'express';
import { applyNetwork, parseNetworkSettings, readNetwork, readNetworkProfile } from './network.js';

export function createNetworkRouter({ networkEdit, networkInterface }, plc) {
  const router = express.Router();
  let saving = false;

  function pageActive() {
    const { status, values } = plc.getState();
    return status === 'online' && values?.page === 11;
  }

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/', async (request, response) => {
    const localView = request.query.view === 'local';
    if (!localView && !pageActive()) return response.sendStatus(409);
    try {
      const network = await readNetwork(networkInterface);
      if (!localView && networkEdit && !saving) {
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

  router.put('/', express.json({ limit: '2kb' }), async (request, response) => {
    if (!networkEdit || !['localhost', '127.0.0.1'].includes(request.hostname)
        || request.get('X-APS-Network') !== '1') return response.sendStatus(403);
    if (!pageActive() || saving) return response.sendStatus(409);

    const settings = parseNetworkSettings(request.body);
    if (!settings) return response.sendStatus(400);

    saving = true;
    try {
      const profile = await readNetworkProfile(networkInterface);
      if (!pageActive() || profile.uuid !== settings.uuid) return response.sendStatus(409);
      const saved = await applyNetwork(networkInterface, profile, settings, plc.lastReadTime, pageActive);
      return response.sendStatus(saved ? 204 : 422);
    } catch (error) {
      console.warn(`Configurazione Ethernet: ${error.message}`);
      return response.sendStatus(503);
    } finally {
      saving = false;
    }
  });

  return router;
}
