import express from 'express';

export async function acceptTag(plc, payload) {
  const { uid, data } = payload ?? {};
  if (typeof uid !== 'string' || !/^(?:[0-9a-f]{2}){1,8}$/i.test(uid) || /^0+$/.test(uid)) {
    return { status: 400, body: { written: false, message: 'Invalid tag UID' } };
  }

  const uidOnly = data == null || data === '' || data === '00000000';
  if (!uidOnly && (typeof data !== 'string' || !/^F[0-9]{6}E$/.test(data))) {
    return { status: 400, body: { written: false, message: 'Invalid tag data' } };
  }

  const uidBuffer = Buffer.from(uid.padEnd(16, '0'), 'hex');
  const dataBuffer = uidOnly ? undefined : Buffer.alloc(4);
  if (dataBuffer) {
    dataBuffer.writeInt16BE(Number(data.slice(1, 3)), 0);
    dataBuffer.writeInt16BE(Number(data.slice(3, 7)), 2);
  }

  const result = await plc.writeTag(uidBuffer, dataBuffer);
  if (result === 'busy') {
    return { status: 409, body: { written: false, message: 'Previous tag still pending' } };
  }
  if (result === 'unavailable') {
    return { status: 503, body: { written: false, message: 'PLC write unavailable' } };
  }
  return { status: 200, body: { uid, data, written: true } };
}

export function createTagRouter(plc) {
  const router = express.Router();
  router.post('/tag', express.json({ limit: '1kb' }), async (request, response) => {
    const { status, body } = await acceptTag(plc, request.body);
    return response.status(status).json(body);
  });
  return router;
}
