import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createCameraRouter } from './camera-router.js';
import { readConfig } from './config.js';
import { createLocalAccess } from './local-access.js';
import { createNetworkRouter } from './network-router.js';
import { startPlc } from './plc.js';
import { startRfidSocket } from './rfid-socket.js';
import { encodeTagData } from './tag.js';

const config = readConfig();
const app = express();
app.disable('x-powered-by');
const server = app.listen(config.port, '127.0.0.1');
await once(server, 'listening');
const plc = startPlc(config);
const localAccess = createLocalAccess(config.networkPin, plc);
const cameraController = new AbortController();
app.get('/api/kiosk/state', (_request, response) => {
  response.set('Cache-Control', 'no-store').json({
    ...plc.getState(), kioskName: config.kioskName, faceId: config.faceId, faceAccess: config.faceAccess,
  });
});
app.use('/api/kiosk/network', createNetworkRouter(config, plc, localAccess));
const canRecognize = config.faceId ? () => {
  const { status, values } = plc.getState();
  return status === 'online' && values?.page === 1;
} : undefined;
const submitFaceAccess = config.faceAccess ? async (userId, signal) => {
  const cardNr = Number(userId);
  if (!Number.isInteger(cardNr) || cardNr < 1 || cardNr > 9999) return 'invalid_card';
  const result = await plc.writeTag(Buffer.alloc(8), encodeTagData(config.parkId, cardNr), signal);
  return result === 'written' ? 'access_sent' : result;
} : undefined;
app.use('/api/kiosk/camera', createCameraRouter(localAccess, cameraController.signal, {
  canRecognize, traceFace: config.faceIdTrace, submitFaceAccess,
}));
const rfid = config.rfidSocket
  ? startRfidSocket(config.rfidSocket, plc, localAccess.localViewAvailable)
  : undefined;
app.post('/api/kiosk/rfid/:operation', express.json({ limit: '1kb' }), async (request, response) => {
  const { operation } = request.params;
  if (operation !== 'initialize' && operation !== 'inspect') return response.sendStatus(404);
  response.set('Cache-Control', 'no-store');
  const pinStatus = localAccess.pinStatus(request);
  if (pinStatus !== 200) return response.sendStatus(pinStatus);
  if (!localAccess.localViewAvailable()) return response.sendStatus(409);

  let command = { inspect: true };
  if (operation === 'initialize') {
    const { parkId, tagNr } = request.body ?? {};
    if (typeof parkId !== 'string' || !/^\d{2}$/.test(parkId)
        || typeof tagNr !== 'string' || !/^\d{4}$/.test(tagNr)) return response.sendStatus(400);
    command = { initialize: `F${parkId}${tagNr}E` };
  }

  const controller = new AbortController();
  response.once('close', () => controller.abort());
  const outcome = await rfid?.request(command, controller.signal) ?? { result: 'unavailable' };
  if (response.destroyed) return;
  const status = {
    written: 200, formatted: 200, blank: 200, damaged: 422, unreadable: 422,
    conflict: 409, unverified: 422, unavailable: 503, timeout: 504,
  }[outcome.result];
  return response.status(status).json(outcome);
});
app.post('/api/kiosk/confirm', express.json({ limit: '1kb' }), async (request, response) => {
  const { answer, step, uid, faceAttemptId } = request.body ?? {};
  if (typeof answer !== 'boolean' || typeof uid !== 'string' || !/^[A-F0-9]{16}$/.test(uid)
      || (answer && (!Number.isInteger(step) || step < 0 || step > 2))) {
    return response.status(400).json({ message: 'Invalid confirmation' });
  }

  const result = await plc.answerConfirmation({ answer, step, uid, faceAttemptId });
  if (result === 'stale') return response.status(409).json({ message: 'Confirmation is no longer current' });
  if (result === 'unavailable') return response.status(503).json({ message: 'PLC write unavailable' });
  return response.json(result);
});
app.post('/api/kiosk/close', express.json({ limit: '1kb' }), async (request, response) => {
  const { action, id, uid, faceAttemptId } = request.body ?? {};
  if (!['press', 'hold', 'release'].includes(action)
      || typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id)
      || typeof uid !== 'string' || !/^[A-F0-9]{16}$/.test(uid)) {
    return response.status(400).json({ message: 'Invalid close command' });
  }

  if (action === 'press') {
    response.once('close', () => {
      if (!response.writableEnded) void plc.controlClose({ action: 'release', id, uid, faceAttemptId });
    });
  }

  const result = await plc.controlClose({ action, id, uid, faceAttemptId });
  if (result === 'stale') return response.status(409).json({ message: 'Close command is no longer current' });
  if (result === 'unavailable') return response.status(503).json({ message: 'PLC write unavailable' });
  return response.json({ written: true });
});
app.post('/api/kiosk/key', express.json({ limit: '1kb' }), async (request, response) => {
  const { key, step, uid, faceAttemptId } = request.body ?? {};
  if (typeof key !== 'string' || !/^[0-9A-F]$/i.test(key)
      || typeof uid !== 'string' || !/^[A-F0-9]{16}$/.test(uid)
      || !Number.isInteger(step) || step < 0 || step > 2) {
    return response.status(400).json({ message: 'Invalid key command' });
  }

  const result = await plc.pressKey({ key, step, uid, faceAttemptId, cancelled: () => response.destroyed });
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
  rfid?.stop();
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
