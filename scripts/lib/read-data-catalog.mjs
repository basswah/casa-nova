import { execFileSync } from 'node:child_process';
import { catalogSql } from './data-schema-contract.mjs';

export function readDataCatalog(container) {
  if (!/^casa-nova-sql-audit-[a-f0-9]{8}$/.test(container ?? '')) throw new Error('Expected an audit container.');
  const inspect = JSON.parse(execFileSync('docker', ['inspect', container], { encoding: 'utf8' }))[0];
  if (inspect.HostConfig.NetworkMode !== 'none' || !inspect.HostConfig.Tmpfs?.['/var/lib/postgresql/data']
    || inspect.Mounts.some(mount => mount.Type !== 'tmpfs')) throw new Error('Expected an isolated tmpfs database.');
  return JSON.parse(execFileSync('docker', ['exec', '-i', container, 'psql', '-X', '-qAt',
    '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-f', '-'],
  { input: catalogSql, encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));
}
