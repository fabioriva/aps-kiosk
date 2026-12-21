import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createCameraRouter } from './camera-router.js';
import { readConfig } from './config.js';
import { createLocalAccess } from './local-access.js';
import { createNetworkRouter } from './network-router.js';
import { startPlc } from './plc.js';
import { createTagRouter } from './tag.js';

const config = readConfig();
const app = express();
app.disable('x-powered-by');
const server = app.listen(config.port, '127.0.0.1');
await once(server, 'listening');
const plc = startPlc(config);
const localAccess = createLocalAccess(config.networkPin, plc);
const cameraController = new AbortController();
app.get('/api/kiosk/state', (_request, response) => {
  response.set('Cache-Control', 'no-store').json({ ...plc.getState(), kioskName: config.kioskName, faceId: config.faceId });
});
app.use('/api/kiosk/network', createNetworkRouter(config, plc, localAccess));
const canRecognize = config.faceId ? () => {
  const { status, values } = plc.getState();
  return status === 'online' && values?.page === 1;
} : undefined;
app.use('/api/kiosk/camera', createCameraRouter(localAccess, cameraController.signal, canRecognize));
app.use('/api/kiosk', createTagRouter(plc));
app.post('/api/kiosk/confirm', express.json({ limit: '1kb' }), async (request, response) => {
  const { answer, step, uid } = request.body ?? {};
  if (typeof answer !== 'boolean' || typeof uid !== 'string' || !/^[A-F0-9]{16}$/.test(uid)
      || (answer && (!Number.isInteger(step) || step < 0 || step > 2))) {
    return response.status(400).json({ message: 'Invalid confirmation' });
  }

  const result = await plc.answerConfirmation({ answer, step, uid });
  if (result === 'stale') return response.status(409).json({ message: 'Confirmation is no longer current' });
  if (result === 'unavailable') return response.status(503).json({ message: 'PLC write unavailable' });
  return response.json(result);
});
app.post('/api/kiosk/close', express.json({ limit: '1kb' }), async (request, response) => {
  const { action, id, uid } = request.body ?? {};
  if (!['press', 'hold', 'release'].includes(action)
      || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)
      || typeof uid !== 'string' || !/^[A-F0-9]{16}$/.test(uid)) {
    return response.status(400).json({ message: 'Invalid close command' });
  }

  if (action === 'press') {
    response.once('close', () => {
      if (!response.writableEnded) void plc.controlClose({ action: 'release', id, uid });
    });
  }

  const result = await plc.controlClose({ action, id, uid });
  if (result === 'stale') return response.status(409).json({ message: 'Close command is no longer current' });
  if (result === 'unavailable') return response.status(503).json({ message: 'PLC write unavailable' });
  return response.json({ written: true });
});
app.post('/api/kiosk/key', express.json({ limit: '1kb' }), async (request, response) => {
  const { key, step, uid } = request.body ?? {};
  if (typeof key !== 'string' || !/^[0-9A-F]$/i.test(key)
      || typeof uid !== 'string' || !/^[A-F0-9]{16}$/.test(uid)
      || !Number.isInteger(step) || step < 0 || step > 2) {
    return response.status(400).json({ message: 'Invalid key command' });
  }

  const result = await plc.pressKey({ key, step, uid, cancelled: () => response.destroyed });
  if (result === 'stale') return response.status(409).json({ message: 'Key command is no longer current' });
  if (result === 'unavailable') return response.status(503).json({ message: 'PLC write unavailable' });
  return response.json(result);
});
app.use('/api/kiosk', (error, _request, response, _next) => {
  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ written: false, message: 'Invalid JSON' });
  }
  if (error.type === 'entity.too.large') {
    return response.status(413).json({ written: false, message: 'JSON payload too large' });
  }
  console.error(`Kiosk API: ${error.message}`);
  return response.status(500).json({ written: false, message: 'Internal server error' });
});
app.use(express.static(fileURLToPath(new URL('../frontend/dist/', import.meta.url))));
console.log(`APS Kiosk su http://127.0.0.1:${config.port}`);

async function stop() {
  cameraController.abort();
  server.close();
  try {
    await plc.close();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

process.once('SIGINT', stop);
process.once('SIGTERM', stop);
