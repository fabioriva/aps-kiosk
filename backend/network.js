import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const runFile = promisify(execFile);

export async function readNetwork(interfaceName) {
  const { stdout } = await runFile('nmcli', [
    '--colors', 'no', '--mode', 'multiline', '--terse',
    '--fields', 'GENERAL.CONNECTION,IP4.ADDRESS,IP4.GATEWAY,IP4.DNS',
    'device', 'show', interfaceName,
  ], {
    env: { ...process.env, LC_ALL: 'C' },
    timeout: 2500,
    maxBuffer: 32768,
  });

  const network = { interface: interfaceName, profile: null, addresses: [], gateway: null, dns: [] };
  for (const line of stdout.split('\n')) {
    const separator = line.indexOf(':');
    if (separator < 0) continue;
    const field = line.slice(0, separator).replace(/\[\d+\]$/, '');
    const value = line.slice(separator + 1).trim();
    if (!value || value === '--') continue;

    switch (field) {
      case 'GENERAL.CONNECTION': network.profile = value; break;
      case 'IP4.ADDRESS': network.addresses.push(value); break;
      case 'IP4.GATEWAY': network.gateway = value; break;
      case 'IP4.DNS': network.dns.push(value); break;
    }
  }
  return network;
}
