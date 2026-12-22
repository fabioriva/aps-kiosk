import { randomUUID } from 'node:crypto';
import { get } from 'node:http';
import express from 'express';

const SESSION_MS = 10000;
const STREAM_TIMEOUT_MS = 3000;
const MOTION_TIMEOUT_MS = 750;
const COOKIE_NAME = 'aps-camera';
const STREAM_PATH = '/stream.mjpg';
const FACE_PREVIEW_PATH = '/face/preview.mjpg';
const FACE_PREVIEW_COOKIE = 'aps-face-preview';
const FACE_PREVIEW_MS = 8000;
const FACE_BOX_TIMEOUT_MS = 500;
const FACE_TIMEOUT_MS = 6000;
const FACE_STATES = new Set([
  'busy', 'empty', 'no_face', 'multiple', 'too_far', 'unstable', 'unknown', 'unavailable',
]);
const USER_ID = /^[0-9]{1,8}$/;
const CAMERA_URL = 'http://127.0.0.1:8000';

function includesCookie(request, name, id) {
  return (request.get('Cookie') ?? '').split(';')
    .some(cookie => cookie.trim() === `${name}=${id}`);
}

function streamCamera(response, signal) {
  function unavailable() {
    if (response.destroyed || response.writableEnded) return;
    if (response.headersSent) response.destroy();
    else response.sendStatus(503);
  }

  const upstream = get(CAMERA_URL + STREAM_PATH, { signal, timeout: STREAM_TIMEOUT_MS }, video => {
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
}

export function createCameraRouter({ localViewAvailable, fromKiosk, pinStatus }, signal, options) {
  const { canRecognize, traceFace, submitFaceAccess } = options;
  const router = express.Router();
  let pendingSession;
  let facePreview;

  function getFacePreview(request) {
    if (facePreview && !facePreview.controller.signal.aborted
        && performance.now() < facePreview.expiresAt
        && includesCookie(request, FACE_PREVIEW_COOKIE, facePreview.id)) return facePreview;
  }

  router.use((_request, response, next) => {
    response.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/motion', async (_request, response) => {
    const controller = new AbortController();
    response.once('close', () => controller.abort());

    try {
      const camera = await fetch(CAMERA_URL + '/motion', {
        redirect: 'error',
        signal: AbortSignal.any([signal, controller.signal, AbortSignal.timeout(MOTION_TIMEOUT_MS)]),
      });
      if (camera.ok) {
        const state = (await camera.json())?.state;
        if (state === 'idle' || state === 'motion') return response.json({ state });
      } else {
        await camera.body?.cancel();
      }
    } catch {
      // The presentation can keep playing without a camera reading.
    }

    if (!response.destroyed) return response.status(503).json({ state: 'unavailable' });
  });

  if (canRecognize && submitFaceAccess) {
    router.post('/face/preview', (request, response) => {
      if (!fromKiosk(request)) return response.sendStatus(403);
      if (!canRecognize()) return response.sendStatus(409);

      facePreview?.controller.abort();
      facePreview = {
        id: randomUUID(),
        controller: new AbortController(),
        expiresAt: performance.now() + FACE_PREVIEW_MS,
        used: false,
      };
      return response.cookie(FACE_PREVIEW_COOKIE, facePreview.id, {
        httpOnly: true,
        sameSite: 'strict',
        path: request.baseUrl + '/face',
        maxAge: FACE_PREVIEW_MS,
      }).sendStatus(204);
    });

    router.get(FACE_PREVIEW_PATH, (request, response) => {
      if (request.method !== 'GET') return response.sendStatus(405);
      if (!canRecognize()) return response.sendStatus(409);
      const preview = getFacePreview(request);
      if (!preview || preview.used) return response.sendStatus(403);
      const remaining = Math.ceil(preview.expiresAt - performance.now());

      preview.used = true;
      const pageCheck = setInterval(() => {
        if (!canRecognize()) preview.controller.abort();
      }, 200);
      response.once('close', () => clearInterval(pageCheck));
      streamCamera(response, AbortSignal.any([
        signal, preview.controller.signal, AbortSignal.timeout(remaining),
      ]));
    });

    router.get('/face/box', async (request, response) => {
      if (!fromKiosk(request)) return response.sendStatus(403);
      if (!canRecognize()) return response.sendStatus(409);
      const preview = getFacePreview(request);
      if (!preview) return response.sendStatus(403);

      let box = null;
      try {
        const camera = await fetch(CAMERA_URL + '/face/box', {
          headers: { 'X-APS-Face': '1', 'X-APS-Face-Preview': preview.id },
          redirect: 'error',
          signal: AbortSignal.any([signal, preview.controller.signal, AbortSignal.timeout(FACE_BOX_TIMEOUT_MS)]),
        });
        if (camera.ok) {
          const result = (await camera.json())?.box;
          if (Array.isArray(result) && result.length === 4 && result.every(Number.isFinite)) box = result;
        } else {
          await camera.body?.cancel();
        }
      } catch {
        // The preview can continue without a face box.
      }
      if (!canRecognize() || getFacePreview(request) !== preview) box = null;
      if (!response.destroyed) return response.json({ box });
    });
  }

  if (canRecognize) {
    router.post('/face/:operation', express.json({ limit: '128b' }), async (request, response) => {
      const { operation } = request.params;
      const manageProfile = operation === 'enroll' || operation === 'remove';
      const access = operation === 'access' && submitFaceAccess;
      if (!manageProfile && !access && operation !== 'recognize') return response.sendStatus(404);

      const started = traceFace && !manageProfile ? performance.now() : null;
      let cameraStatus;
      let cameraState;
      let reason;
      if (started !== null) {
        response.once('close', () => {
          console.info('Face recognition', JSON.stringify({
            durationMs: Math.round(performance.now() - started),
            response: response.writableFinished ? response.statusCode : 'cancelled',
            cameraStatus, cameraState, reason,
          }));
        });
      }
      if (!fromKiosk(request)) return response.sendStatus(403);
      const preview = access ? getFacePreview(request) : undefined;
      if (preview) {
        response.once('close', () => {
          preview.controller.abort();
          if (facePreview === preview) facePreview = undefined;
        });
      }

      const { userId } = request.body ?? {};
      if (manageProfile) {
        if (!localViewAvailable()) return response.sendStatus(409);
        const status = pinStatus(request);
        if (status !== 200) return response.sendStatus(status);
        if (typeof userId !== 'string' || !USER_ID.test(userId)) return response.sendStatus(400);
      } else if (!canRecognize()) {
        return response.sendStatus(409);
      }

      const controller = new AbortController();
      response.once('close', () => controller.abort());
      try {
        const camera = await fetch(`${CAMERA_URL}/face/${access ? 'recognize' : operation}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-APS-Face': '1',
            ...(preview ? { 'X-APS-Face-Preview': preview.id } : {}),
          },
          body: JSON.stringify(manageProfile ? { userId } : {}),
          redirect: 'error',
          signal: AbortSignal.any([signal, controller.signal, AbortSignal.timeout(FACE_TIMEOUT_MS)]),
        });
        cameraStatus = camera.status;
        if (camera.ok) {
          const { state, userId: matched } = await camera.json();
          if (state === 'matched' || FACE_STATES.has(state)) cameraState = state;
          const allowed = manageProfile ? localViewAvailable() : canRecognize();
          if (!allowed) reason = 'page_changed';
          if (!response.destroyed && allowed) {
            if (!manageProfile && state === 'matched' && typeof matched === 'string' && USER_ID.test(matched)) {
              if (access) {
                const state = await submitFaceAccess(matched, controller.signal);
                if (!response.destroyed) return response.json({ state });
                return;
              }
              return response.json({ state, userId: matched });
            }
            const profileStates = operation === 'remove' ? ['removed', 'missing']
              : operation === 'enroll' ? ['enrolled', 'duplicate', 'full'] : [];
            if (FACE_STATES.has(state) || profileStates.includes(state)) {
              return response.json({ state });
            }
          }
        } else {
          await camera.body?.cancel();
        }
      } catch (error) {
        reason = error.name;
      }
      if (!response.destroyed) return response.status(503).json({ state: 'unavailable' });
    });
  }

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
    if (!pendingSession || performance.now() >= pendingSession.expiresAt
      || !includesCookie(request, COOKIE_NAME, pendingSession.id)) return response.sendStatus(403);

    pendingSession = undefined;
    response.clearCookie(COOKIE_NAME, { path: request.baseUrl + STREAM_PATH });
    streamCamera(response, signal);
  });

  return router;
}
