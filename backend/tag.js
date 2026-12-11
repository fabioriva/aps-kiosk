import express from 'express';

export function createTagRouter(plc) {
  const router = express.Router();

  router.post('/tag', express.json({ limit: '1kb' }), async (request, response) => {
    const { uid, data } = request.body ?? {};
    if (typeof uid !== 'string' || !/^(?:[0-9a-f]{2}){1,8}$/i.test(uid) || /^0+$/.test(uid)) {
      return response.status(400).json({ written: false, message: 'Invalid tag UID' });
    }

    const uidOnly = data == null || data === '' || data === '00000000';
    if (!uidOnly && (typeof data !== 'string' || !/^F[0-9]{6}E$/.test(data))) {
      return response.status(400).json({ written: false, message: 'Invalid tag data' });
    }

    const uidBuffer = Buffer.from(uid.padEnd(16, '0'), 'hex');
    const dataBuffer = uidOnly ? undefined : Buffer.alloc(4);
    if (dataBuffer) {
      dataBuffer.writeInt16BE(Number(data.slice(1, 3)), 0);
      dataBuffer.writeInt16BE(Number(data.slice(3, 7)), 2);
    }

    const result = await plc.writeTag(uidBuffer, dataBuffer);
    if (result === 'busy') {
      return response.status(409).json({ written: false, message: 'Previous tag still pending' });
    }
    if (result === 'unavailable') {
      return response.status(503).json({ written: false, message: 'PLC write unavailable' });
    }
    return response.json({ uid, data, written: true });
  });

  router.use((error, _request, response, _next) => {
    if (error.type === 'entity.parse.failed') {
      return response.status(400).json({ written: false, message: 'Invalid JSON' });
    }
    if (error.type === 'entity.too.large') {
      return response.status(413).json({ written: false, message: 'JSON payload too large' });
    }
    console.error(`RFID: ${error.message}`);
    return response.status(500).json({ written: false, message: 'Internal server error' });
  });

  return router;
}
