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

export function readConfig() {
  try {
    loadEnvFile();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  const ip = process.env.IP;
  if (!isIPv4(ip ?? '')) throw new Error('Imposta IP con l’indirizzo IPv4 del PLC in .env');

  const amount = integer('DB_AMOUNT', 20, 2 ** 21, 20);
  return {
    ip,
    port: integer('PORT', 1, 65535, 9999),
    rack: integer('RACK', 0, 7),
    slot: integer('SLOT', 0, 31),
    db: integer('DB_NR', 0, 65535),
    offset: integer('DB_START', 0, 2 ** 21 - amount),
    amount,
    pollMs: integer('POLL', 1, 2 ** 31 - 1, 200),
  };
}
