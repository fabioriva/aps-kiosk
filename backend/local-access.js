import { timingSafeEqual } from 'node:crypto';

const MAX_PIN_FAILURES = 5;
const PIN_LOCK_MS = 60000;

export function createLocalAccess(networkPin, plc) {
  let pinFailures = 0;
  let lockedUntil = 0;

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

  return { localViewAvailable, fromKiosk, pinStatus };
}
