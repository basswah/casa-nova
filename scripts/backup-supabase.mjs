import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { packBackup, unpackBackup } from './backup-archive.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dpapi = path.join(root, 'scripts', 'backup-dpapi.ps1');
const directory = path.join(root, '.security', 'backups');
const mode = process.argv[2];
const limit = 256 * 1024 * 1024;

function protectKey(bytes, operation) {
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-File', dpapi, operation], {
    input: bytes.toString('base64'), encoding: 'utf8', windowsHide: true, maxBuffer: 1024 * 1024,
  });
  if (result.status !== 0) throw new Error('Windows key protection failed');
  return Buffer.from(result.stdout.trim(), 'base64');
}

function dump(args) {
  const executable = process.env.SUPABASE_CLI_PATH;
  if (!executable) throw new Error('Set SUPABASE_CLI_PATH to the Supabase CLI executable');
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['db', 'dump', '--linked', ...args], { cwd: root, windowsHide: true });
    const chunks = [];
    let size = 0;
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > limit) child.kill();
      else chunks.push(chunk);
    });
    // CLI diagnostics may contain connection details. Keep them out of logs.
    child.stderr.resume();
    child.on('error', () => reject(new Error('Could not start Supabase CLI')));
    child.on('close', code => {
      if (code !== 0 || size > limit) reject(new Error('Supabase dump failed or exceeded the size limit'));
      else resolve(Buffer.concat(chunks));
    });
  });
}

function sourceColumns() {
  const executable = process.env.SUPABASE_CLI_PATH;
  if (!executable) throw new Error('Set SUPABASE_CLI_PATH to the Supabase CLI executable');
  const query = `select json_agg(json_build_object(
    'schema', n.nspname, 'table', c.relname, 'column', a.attname,
    'type', format_type(a.atttypid, a.atttypmod)
  ) order by n.nspname, c.relname, a.attnum) as columns
  from pg_attribute a join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname in ('auth', 'storage') and c.relkind in ('r', 'p')
    and a.attnum > 0 and not a.attisdropped`;
  const result = spawnSync(executable, ['db', 'query', '--linked', '--output', 'json',
    '--log-level', 'error', query], {
    cwd: root, encoding: 'utf8', windowsHide: true, maxBuffer: 8 * 1024 * 1024,
  });
  if (result.status !== 0) throw new Error('Could not export source column metadata');
  let columns;
  try { columns = JSON.parse(result.stdout).rows[0].columns; }
  catch { throw new Error('Invalid source column metadata'); }
  if (!Array.isArray(columns) || !columns.length) throw new Error('Empty source column metadata');
  return columns;
}

async function createBackup() {
  process.loadEnvFile(path.join(root, '.env'));
  const url = process.env.VITE_SUPABASE_URL;
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const linked = (await readFile(path.join(root, 'supabase', '.temp', 'project-ref'), 'utf8')).trim();
  if (!url || !secret || new URL(url).hostname !== linked + '.supabase.co') {
    throw new Error('Linked project and configured Supabase URL must match');
  }
  const entries = [];
  const jobs = [
    ['sql/roles.sql', ['--role-only']],
    ['sql/schema.sql', []],
    ['sql/managed-schema.sql', ['--schema', 'auth,storage']],
    ['sql/data.sql', ['--data-only', '--use-copy', '--exclude', 'storage.buckets_vectors', '--exclude', 'storage.vector_indexes']],
    ['sql/history-schema.sql', ['--schema', 'supabase_migrations']],
    ['sql/history-data.sql', ['--schema', 'supabase_migrations', '--data-only', '--use-copy']],
  ];
  for (const [name, args] of jobs) {
    const data = await dump(args);
    if (!data.length) throw new Error('Empty SQL export');
    entries.push({ name, data });
    console.log('Exported ' + name);
  }
  const metadataName = 'metadata/source-columns.json';
  entries.push({ name: metadataName, data: Buffer.from(JSON.stringify(sourceColumns())) });
  const sql = entries.find(entry => entry.name === 'sql/data.sql').data.toString();
  if (!/COPY (?:["']?public["']?\.)["']?products["']?\s/i.test(sql) ||
      !/COPY (?:["']?auth["']?\.)["']?users["']?\s/i.test(sql)) {
    throw new Error('Data export is missing required public or auth tables');
  }
  const client = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: buckets, error: bucketError } = await client.storage.listBuckets();
  if (bucketError) throw new Error('Could not list Storage buckets');
  const storageManifest = [];
  for (const bucket of buckets) {
    const folders = [''];
    while (folders.length) {
      const prefix = folders.pop();
      for (let offset = 0; ; offset += 100) {
        const { data, error } = await client.storage.from(bucket.name).list(prefix, {
          limit: 100, offset, sortBy: { column: 'name', order: 'asc' },
        });
        if (error || !data) throw new Error('Could not list Storage objects');
        for (const item of data) {
          const objectPath = prefix ? prefix + '/' + item.name : item.name;
          if (!item.id) { folders.push(objectPath); continue; }
          const { data: blob, error: downloadError } = await client.storage.from(bucket.name).download(objectPath);
          if (downloadError || !blob) throw new Error('Could not download a Storage object');
          const bytes = Buffer.from(await blob.arrayBuffer());
          if (typeof item.metadata?.size === 'number' && item.metadata.size !== bytes.length) {
            throw new Error('Storage object size mismatch');
          }
          const name = 'storage/' + bucket.name + '/' + objectPath;
          entries.push({ name, data: bytes, contentType: blob.type || item.metadata?.mimetype || 'application/octet-stream' });
          storageManifest.push({ bucket: bucket.name, path: objectPath, name });
        }
        if (data.length < 100) break;
      }
    }
  }
  entries.push({ name: 'manifest.json', data: Buffer.from(JSON.stringify({
    version: 1, project: linked, createdAt: new Date().toISOString(), buckets, storage: storageManifest,
    sqlEntries: jobs.map(([name]) => name), extraEntries: [metadataName],
  })) });
  if (entries.reduce((sum, entry) => sum + entry.data.length, 0) > limit) throw new Error('Backup exceeds memory limit');
  const key = randomBytes(32);
  const archive = packBackup(entries, key);
  const protectedKey = protectKey(key, 'protect');
  const verified = unpackBackup(archive, protectKey(protectedKey, 'unprotect'));
  if (verified.entries.length !== entries.length) throw new Error('Backup verification failed');
  await mkdir(directory, { recursive: true });
  const stem = 'casa-nova-' + new Date().toISOString().replace(/[:.]/g, '-');
  await writeFile(path.join(directory, stem + '.key.dpapi'), protectedKey, { flag: 'wx' });
  await writeFile(path.join(directory, stem + '.cnbackup'), archive, { flag: 'wx' });
  key.fill(0);
  console.log('Encrypted backup verified:', stem, 'SQL files:', jobs.length, 'Storage objects:', storageManifest.length);
}

async function verifyBackup() {
  const stem = process.argv[3];
  if (!stem || !/^casa-nova-[0-9T-Z-]+$/.test(stem)) throw new Error('Provide a backup stem');
  const key = protectKey(await readFile(path.join(directory, stem + '.key.dpapi')), 'unprotect');
  const { entries } = unpackBackup(await readFile(path.join(directory, stem + '.cnbackup')), key);
  key.fill(0);
  const manifest = JSON.parse(entries.find(entry => entry.name === 'manifest.json').data);
  if (entries.length !== manifest.storage.length + (manifest.sqlEntries?.length ?? 5) +
      (manifest.extraEntries?.length ?? 0) + 1) throw new Error('Unexpected entry count');
  console.log('Backup integrity verified. Storage objects:', manifest.storage.length);
}

try {
  if (mode === 'create') await createBackup();
  else if (mode === 'verify') await verifyBackup();
  else throw new Error('Use create or verify');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
