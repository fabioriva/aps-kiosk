export function encodeTagData(parkId, cardNr) {
  const data = Buffer.alloc(4);
  data.writeInt16BE(parkId, 0);
  data.writeInt16BE(cardNr, 2);
  return data;
}

export function isTagUid(uid) {
  return typeof uid === 'string' && /^(?:[0-9a-f]{2}){1,8}$/i.test(uid) && !/^0+$/.test(uid);
}

export async function acceptTag(plc, payload) {
  const { uid, data } = payload ?? {};
  if (!isTagUid(uid)) {
    return { status: 400, body: { written: false, message: 'Invalid tag UID' } };
  }

  const uidOnly = data == null || data === '' || data === '00000000';
  if (!uidOnly && (typeof data !== 'string' || !/^F[0-9]{6}E$/.test(data))) {
    return { status: 400, body: { written: false, message: 'Invalid tag data' } };
  }

  const uidBuffer = Buffer.from(uid.padEnd(16, '0'), 'hex');
  const dataBuffer = uidOnly ? undefined : encodeTagData(Number(data.slice(1, 3)), Number(data.slice(3, 7)));

  const result = await plc.writeTag(uidBuffer, dataBuffer);
  if (result === 'busy') {
    return { status: 409, body: { written: false, message: 'Previous tag still pending' } };
  }
  if (result === 'unavailable') {
    return { status: 503, body: { written: false, message: 'PLC write unavailable' } };
  }
  return { status: 200, body: { uid, data, written: true } };
}
