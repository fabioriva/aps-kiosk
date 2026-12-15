import { randomUUID } from 'node:crypto';
import { get } from 'node:http';
import express from 'express';

const SESSION_MS = 10000;
const STREAM_TIMEOUT_MS = 3000;
const COOKIE_NAME = 'aps-camera';
const STREAM_PATH = '/stream.mjpg';
const CAMERA_URL = 'http://127.0.0.1:8000/stream.mjpg';

export function createCameraRouter({ localViewAvailable, pinStatus }, signal) {
  const router = express.Router();
  let pendingSession;

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.post('/session', (request, response) => {
    if (!localViewAvailable()) return response.sendStatus(409);
    const status = pinStatus(request);
    if (status !== 200) return response.sendStatus(status);

    pendingSession = { id: randomUUID(), expiresAt: performance.now() + SESSION_MS };
    return response.cookie(COOKIE_NAME, pendingSession.id, {
      httpOnly: true,
      sameSite: 'strict',
      path: request.baseUrl + STREAM_PATH,
      maxAge: SESSION_MS,
    }).sendStatus(204);
  });

  router.get(STREAM_PATH, (request, response) => {
    if (request.method !== 'GET') return response.sendStatus(405);
    if (!localViewAvailable()) return response.sendStatus(409);
    const cookie = (request.get('Cookie') ?? '').split(';').map(value => value.trim());
    if (!pendingSession || performance.now() >= pendingSession.expiresAt
      || !cookie.includes(`${COOKIE_NAME}=${pendingSession.id}`)) return response.sendStatus(403);

    pendingSession = undefined;
    response.clearCookie(COOKIE_NAME, { path: request.baseUrl + STREAM_PATH });

    function unavailable() {
      if (response.destroyed || response.writableEnded) return;
      if (response.headersSent) response.destroy();
      else response.sendStatus(503);
    }

    const upstream = get(CAMERA_URL, { signal, timeout: STREAM_TIMEOUT_MS }, video => {
      const contentType = video.headers['content-type'];
      video.on('error', unavailable);
      if (video.statusCode !== 200 || !/^multipart\/x-mixed-replace\s*;\s*boundary=/i.test(contentType ?? '')) {
        video.destroy();
        unavailable();
        return;
      }
      response.set('Content-Type', contentType);
      response.set('Cross-Origin-Resource-Policy', 'same-origin');
      video.pipe(response);
    });
    upstream.once('timeout', () => upstream.destroy(new Error('Camera stream timed out')));
    upstream.on('error', unavailable);
    response.once('close', () => upstream.destroy());
  });

  return router;
}
