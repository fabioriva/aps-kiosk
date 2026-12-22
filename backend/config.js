import { isIPv4 } from 'node:net';
import { loadEnvFile } from 'node:process';

function integer(name, min, max, fallback) {
  const raw = process.env[name] ?? fallback;
  const value = Number(raw);
  if (!/^\d+$/.test(String(raw)) || !Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${name} deve essere un intero tra ${min} e ${max}`);
  }
  return value;
}

function optionalOffset(name, size) {
  return process.env[name]?.trim() ? integer(name, 0, 2 ** 21 - size) : undefined;
}

function overlaps(first, firstSize, second, secondSize) {
  return first !== undefined && second !== undefined
    && first < second + secondSize && second < first + firstSize;
}

export function readConfig() {
  try {
    loadEnvFile();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const ip = process.env.IP;
  if (!isIPv4(ip ?? '')) throw new Error('Imposta IP con l’indirizzo IPv4 del PLC in .env');

  const amount = integer('DB_AMOUNT', 20, 2 ** 21, 20);
  const uidOffset = optionalOffset('OFFSET_UID', 8);
  const dataOffset = optionalOffset('OFFSET_DATA', 4);
  const bitsOffset = optionalOffset('OFFSET_BITS', 2);
  const keyOffset = optionalOffset('OFFSET_KEY', 1);
  if (overlaps(uidOffset, 8, dataOffset, 4)
      || overlaps(bitsOffset, 2, uidOffset, 8) || overlaps(bitsOffset, 2, dataOffset, 4)
      || overlaps(keyOffset, 1, uidOffset, 8) || overlaps(keyOffset, 1, dataOffset, 4)
      || overlaps(keyOffset, 1, bitsOffset, 2)) {
    throw new Error('Le aree PLC di OFFSET_UID, OFFSET_DATA, OFFSET_BITS e OFFSET_KEY si sovrappongono');
  }

  const networkInterface = process.env.NETWORK_INTERFACE?.trim() || 'eth0';
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,14}$/.test(networkInterface)) {
    throw new Error('NETWORK_INTERFACE deve indicare un’interfaccia di rete valida');
  }

  const pin = process.env.NETWORK_PIN ?? '';
  const faceId = process.env.FACE_ID === '1';
  const faceAccess = faceId && process.env.FACE_ACCESS === '1';
  const parkId = faceAccess ? integer('PARK_ID', 0, 99) : undefined;
  if (faceAccess && (uidOffset === undefined || dataOffset === undefined)) {
    throw new Error('FACE_ACCESS richiede OFFSET_UID e OFFSET_DATA');
  }
  const rfidSocket = process.env.RFID_SOCKET?.trim();
  if (rfidSocket && (!rfidSocket.startsWith('/') || Buffer.byteLength(rfidSocket) > 107)) {
    throw new Error('RFID_SOCKET deve essere un percorso assoluto di massimo 107 byte');
  }

  return {
    ip,
    rfidSocket,
    faceId,
    faceAccess,
    parkId,
    faceIdTrace: process.env.FACE_ID_TRACE === '1',
    kioskName: process.env.KIOSK?.trim() || 'APS Kiosk',
    networkInterface,
    networkEdit: process.env.NETWORK_EDIT === '1',
    networkPin: /^\d{3}$/.test(pin) ? pin : undefined,
    port: integer('PORT', 1, 65535, 9999),
    rack: integer('RACK', 0, 7),
    slot: integer('SLOT', 0, 31),
    db: integer('DB_NR', 0, 65535),
    offset: integer('DB_START', 0, 2 ** 21 - amount),
    amount,
    uidOffset,
    dataOffset,
    bitsOffset,
    keyOffset,
    pollMs: integer('POLL', 1, 2 ** 31 - 1, 200),
  };
}
