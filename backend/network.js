import { execFile } from 'node:child_process';
import { isIPv4 } from 'node:net';
import { networkInterfaces } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';

const runFile = promisify(execFile);

const NM = 'org.freedesktop.NetworkManager';
const NM_PATH = '/org/freedesktop/NetworkManager';

async function command(program, args, timeout = 2500) {
  const { stdout } = await runFile(program, args, {
    env: { ...process.env, LC_ALL: 'C' },
    timeout,
    maxBuffer: 32768,
  });
  return stdout;
}

function readIPv4(interfaceName) {
  return (networkInterfaces()[interfaceName] ?? [])
    .filter(address => address.family === 'IPv4' && address.cidr)
    .map(address => address.cidr);
}

async function waitForIPv4(interfaceName, settings) {
  const expected = settings.method === 'manual' ? settings.addresses.split(',') : [];
  const deadline = performance.now() + 5000;
  do {
    const addresses = readIPv4(interfaceName);
    if (addresses.length && expected.every(address => addresses.includes(address))) return;
    await delay(250);
  } while (performance.now() < deadline);

  throw new Error(expected.length
    ? `IPv4 richiesti non rilevati su ${interfaceName}: ${expected.join(', ')}`
    : `Nessun indirizzo IPv4 rilevato su ${interfaceName} dopo l’attivazione`);
}

export async function readNetwork(interfaceName) {
  const stdout = await command('nmcli', [
    '--colors', 'no', '--mode', 'multiline', '--terse',
    '--fields', 'GENERAL.CONNECTION,IP4.GATEWAY,IP4.DNS',
    'device', 'show', interfaceName,
  ]);

  const network = { interface: interfaceName, profile: null, addresses: readIPv4(interfaceName), gateway: null, dns: [] };
  for (const line of stdout.split('\n')) {
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const field = line.slice(0, separator).replace(/\[\d+\]$/, '');
    const value = line.slice(separator + 1).trim();
    if (!value || value === '--') continue;

    switch (field) {
      case 'GENERAL.CONNECTION': network.profile = value; break;
      case 'IP4.GATEWAY': network.gateway = value; break;
      case 'IP4.DNS': network.dns.push(value); break;
    }
  }
  return network;
}

function bus(action, path, endpoint, member, ...args) {
  return command('busctl', ['--system', '--allow-interactive-authorization=no', '--timeout=2s',
    action, NM, path, endpoint, member, ...args]);
}

function manager(method, ...args) {
  return bus('call', NM_PATH, NM, method, ...args);
}

async function objectPath(result) {
  const match = /^o "(\/org\/freedesktop\/NetworkManager\/[a-zA-Z0-9_/]+)"$/.exec((await result).trim());
  if (!match) throw new Error('Oggetto NetworkManager non disponibile');
  return match[1];
}

async function activeProfilePath(device) {
  const active = await objectPath(bus('get-property', device, `${NM}.Device`, 'ActiveConnection'));
  return objectPath(bus('get-property', active, `${NM}.Connection.Active`, 'Connection'));
}

export async function readNetworkProfile(interfaceName) {
  const device = await objectPath(manager('GetDeviceByIpIface', 's', interfaceName));
  const path = await activeProfilePath(device);
  const stdout = await command('nmcli', ['--escape', 'no', '--get-values',
    'connection.type,connection.uuid,ipv4.method,ipv4.addresses,ipv4.gateway,ipv4.dns',
    'connection', 'show', 'path', path]);
  const [type, uuid, method, addresses, gateway, dns] = stdout.split('\n');
  if (type !== '802-3-ethernet' || !['auto', 'manual'].includes(method)
      || !/^[a-f0-9-]{36}$/i.test(uuid) || dns === undefined) {
    throw new Error('Profilo Ethernet IPv4 non modificabile');
  }
  return { device, path, uuid, settings: { uuid, method, addresses, gateway, dns } };
}

export function parseNetworkSettings(body) {
  const { uuid, method, addresses, gateway, dns } = body ?? {};
  if (typeof uuid !== 'string' || !/^[a-f0-9-]{36}$/i.test(uuid)
      || !['auto', 'manual'].includes(method)
      || [addresses, gateway, dns].some(value => typeof value !== 'string')) return null;

  const addressList = addresses.trim() ? addresses.split(',').map(value => value.trim()) : [];
  const dnsList = dns.trim() ? dns.split(',').map(value => value.trim()) : [];
  const router = gateway.trim();
  if (addressList.length > 8 || dnsList.length > 8
      || dnsList.some(address => !isIPv4(address))) return null;
  if (method === 'auto') {
    if (addressList.length || router) return null;
  } else if (!addressList.length || addressList.some(address => {
    const [ip, prefix, extra] = address.split('/');
    return extra !== undefined || !isIPv4(ip) || !/^([1-9]|[12][0-9]|3[0-2])$/.test(prefix);
  }) || (router && !isIPv4(router))) return null;

  return { uuid, method, addresses: addressList.join(','), gateway: router, dns: dnsList.join(',') };
}

export async function tryNetwork(interfaceName, profile, settings, stillCurrent, lastPlcRead) {
  // The checkpoint belongs to NetworkManager and expires even if this process exits.
  const checkpoint = await objectPath(manager('CheckpointCreate', 'aouu', '1', profile.device, '45', '0'));
  const rollback = async () => {
    const result = await manager('CheckpointRollback', 'o', checkpoint);
    if (result.trim() !== `a{su} 1 "${profile.device}" 0`) {
      throw new Error(`NetworkManager non ha confermato il ripristino: ${result.trim()}`);
    }
  };
  const commit = async () => {
    if (await activeProfilePath(profile.device) !== profile.path) {
      throw new Error('Profilo Ethernet cambiato durante la prova');
    }
    await bus('call', profile.path, `${NM}.Settings.Connection`, 'Save');
    await manager('CheckpointDestroy', 'o', checkpoint);
  };

  try {
    if (await activeProfilePath(profile.device) !== profile.path || !stillCurrent()) {
      throw new Error('Profilo Ethernet o pagina PLC cambiati');
    }
    await command('nmcli', ['--wait', '4', 'connection', 'modify', '--temporary', 'uuid', profile.uuid,
      'ipv4.method', settings.method, 'ipv4.addresses', settings.addresses,
      'ipv4.gateway', settings.gateway, 'ipv4.dns', settings.dns,
      'ipv4.ignore-auto-dns', settings.method === 'auto' && settings.dns ? 'yes' : 'no',
    ], 5000);
    await command('nmcli', ['--wait', '12', 'connection', 'up', 'uuid', profile.uuid,
      'ifname', interfaceName], 13000);

    if (!lastPlcRead) {
      await waitForIPv4(interfaceName, settings);
      const network = await readNetwork(interfaceName);
      await manager('CheckpointAdjustRollbackTimeout', 'ou', checkpoint, '45');
      return { network, commit, rollback };
    }

    const activated = performance.now();
    while (lastPlcRead() <= activated) {
      if (performance.now() - activated >= 10000) throw new Error('PLC non raggiungibile dopo l’attivazione');
      await delay(200);
    }

    await commit();
    return true;
  } catch (error) {
    console.warn(`Configurazione Ethernet: ${error.message}`);
    await rollback();
    return false;
  }
}
