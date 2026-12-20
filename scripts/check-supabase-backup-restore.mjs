import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unpackBackup } from './backup-archive.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const stem = process.argv[2];
const container = 'supabase_db_casa-nova-pos';
const limit = 128 * 1024 * 1024;
let stage = 'initialization';
const run = (exe, args, input) => {
  const result = spawnSync(exe, args, { input, maxBuffer: limit, windowsHide: true, timeout: 180000 });
  if (result.status !== 0 || result.error) {
    const stderr = result.stderr?.toString() || '';
    const reason = ['permission denied', 'already exists', 'does not exist', 'could not connect',
      'unrecognized configuration parameter', 'unsupported version'].find(s => stderr.includes(s)) || 'command error';
    const object = stderr.match(/(?:schema|relation|function|type|extension) "[a-zA-Z0-9_.]+" does not exist|permission denied for (?:schema|table|function|sequence) [a-zA-Z0-9_.]+|must be owner of (?:schema|table|function|extension) [a-zA-Z0-9_.]+/)?.[0];
    const line = stderr.match(/psql:<stdin>:(\d+): ERROR/)?.[1];
    const sourceLine = line && input ? input.toString().split('\n')[Number(line) - 1] || '' : '';
    const command = sourceLine.match(/^\s*(COPY|SELECT|ALTER|SET|INSERT|CREATE|DO)\b/i)?.[1] || '';
    const copyTarget = sourceLine.match(/^COPY\s+("[a-zA-Z0-9_]+"\."[a-zA-Z0-9_]+")/)?.[1] || '';
    const context = stderr.match(/(?:SQL|PL\/pgSQL) function [a-zA-Z0-9_."()]+|COPY [a-zA-Z0-9_.]+, line [0-9]+/)?.[0] || '';
    const location = stderr.match(/LOCATION:\s*[a-zA-Z0-9_]+, [a-zA-Z0-9_.]+:[0-9]+/)?.[0] || '';
    throw new Error('Local verification failed during ' + stage + ' (' + reason + (object ? ': ' + object : '') +
      (line ? ' at line ' + line + ' ' + command + ' ' + copyTarget : '') + (context ? ' ' + context : '') +
      (location ? ' ' + location : '') + ')');
  }
  return result.stdout;
};
const docker = (args, input) => run('docker', args, input);
const local = (args, input) => docker(['exec', '-i', container, ...args], input);
const psql = (database, input) => local(['psql', '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose', '-U', 'supabase_admin', '-d', database, '-f', '-'], input);

let database;
try {
  if (!stem || !/^casa-nova-[0-9T-Z-]+$/.test(stem)) throw new Error('Provide a backup stem');
  stage = 'Docker context check';
  const endpoint = docker(['context', 'inspect', '--format', '{{.Endpoints.docker.Host}}']).toString().trim();
  if (!endpoint.startsWith('npipe://') && !endpoint.startsWith('unix://')) throw new Error('A local Docker context is required');
  if (docker(['inspect', '--format', '{{.Name}}', container]).toString().trim() !== '/' + container) {
    throw new Error('Expected Casa Nova local database container');
  }
  const dir = path.join(root, '.security', 'backups');
  const protectedKey = await readFile(path.join(dir, stem + '.key.dpapi'));
  const key = Buffer.from(run('powershell.exe', ['-NoProfile', '-NonInteractive', '-File',
    path.join(root, 'scripts', 'backup-dpapi.ps1'), 'unprotect'], protectedKey.toString('base64')).toString().trim(), 'base64');
  const { entries } = unpackBackup(await readFile(path.join(dir, stem + '.cnbackup')), key);
  key.fill(0);
  const data = entries.find(entry => entry.name === 'sql/data.sql')?.data;
  if (!data) throw new Error('Missing database data export');
  const sourceColumns = JSON.parse(entries.find(entry => entry.name === 'metadata/source-columns.json')?.data || '[]');
  if (!Array.isArray(sourceColumns) || !sourceColumns.length) throw new Error('Missing source schema metadata');
  // Use the migrated local schema as the restore target. No hosted database is written.
  stage = 'local schema export';
  const schema = local(['pg_dump', '-U', 'supabase_admin', '--schema-only', '--no-owner', '--no-acl', 'postgres']);
  const target = 'cn_restore_verify_' + randomBytes(8).toString('hex');
  stage = 'temporary database creation';
  local(['createdb', '-U', 'supabase_admin', '--template=template0', target]);
  database = target;
  stage = 'temporary schema reset';
  psql(database, 'DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;\n');
  stage = 'local schema restore';
  psql(database, schema);
  const text = data.toString();
  const tables = [];
  const copy = /^COPY "?(\w+)"?\."?(\w+)"? \([^\n]*\) FROM stdin;\r?\n([\s\S]*?)^\\\.[ \t]*\r?$/gm;
  for (const match of text.matchAll(copy)) {
    const count = match[3].split('\n').filter(line => line.length > 0).length;
    tables.push({ schema: match[1], table: match[2], count });
  }
  if (!tables.some(t => t.schema === 'public' && t.table === 'products') ||
      !tables.some(t => t.schema === 'auth' && t.table === 'users')) throw new Error('Required COPY sections missing');
  const catalog = local(['psql', '-X', '-A', '-t', '-U', 'supabase_admin', '-d', database, '-c',
    "SELECT coalesce(json_agg(n.nspname || '.' || c.relname),'[]'::json) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE c.relkind IN ('r','p','S')"]).toString().trim();
  const available = new Set(JSON.parse(catalog));
  const columnCatalog = local(['psql', '-X', '-A', '-t', '-U', 'supabase_admin', '-d', database, '-c',
    "SELECT coalesce(json_agg(n.nspname || '.' || c.relname || '.' || a.attname),'[]'::json) FROM pg_attribute a JOIN pg_class c ON c.oid=a.attrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname IN ('auth','storage') AND a.attnum>0 AND NOT a.attisdropped"]).toString().trim();
  const localColumns = new Set(JSON.parse(columnCatalog));
  const allowedTypes = new Set(['auth.aal_level', 'auth.code_challenge_method', 'auth.factor_status',
    'auth.factor_type', 'auth.oauth_authorization_status', 'auth.oauth_client_type',
    'auth.oauth_registration_type', 'auth.oauth_response_type', 'auth.one_time_token_type',
    'storage.buckettype', 'bigint', 'boolean', 'bytea', 'character varying(100)',
    'character varying(255)', 'character varying(40)', 'character varying(64)', 'inet', 'integer',
    'json', 'jsonb', 'smallint', 'text', 'text[]', 'timestamp with time zone',
    'timestamp without time zone', 'uuid']);
  const additions = [];
  for (const column of sourceColumns) {
    const { schema: s, table: t, column: c, type } = column;
    if (!['auth', 'storage'].includes(s) || !/^[a-z_][a-z0-9_]*$/.test(t) ||
        !/^[a-z_][a-z0-9_]*$/.test(c) || !allowedTypes.has(type)) throw new Error('Invalid source column metadata');
    if (available.has(s + '.' + t) && !localColumns.has(s + '.' + t + '.' + c)) {
      additions.push(`ALTER TABLE "${s}"."${t}" ADD COLUMN "${c}" ${type};`);
    }
  }
  if (additions.length) psql(database, additions.join('\n'));
  const missing = tables.filter(t => !available.has(t.schema + '.' + t.table));
  if (process.argv.includes('--diagnose')) {
    console.log('Known relations:', ['auth.custom_oauth_providers', 'storage.buckets'].map(n => [n, available.has(n)]));
    console.log('Settings:', text.split('\n').filter(l => /^SET (search_path|session_replication_role|row_security)\s*=/i.test(l))
      .map(l => l.match(/^SET (?:search_path|session_replication_role|row_security)\s*=\s*(?:origin|replica|on|off)/i)?.[0] || 'other setting'));
    console.log('Nonempty tables:', tables.filter(t => t.count > 0).length);
    throw new Error('Diagnostic complete');
  }
  if (missing.some(t => t.count > 0)) throw new Error('Local schema lacks a nonempty backup table');
  const skipped = new Set(missing.map(t => t.schema + '.' + t.table));
  const restoredText = text.replace(copy, (block, s, t, body) => skipped.has(s + '.' + t) || !body.trim() ? '' : block)
    .replace(/^SELECT pg_catalog\.setval\('([^']+)'[^\n]*\n/gm, (line, name) =>
      available.has(name.replaceAll('"', '')) ? line : '');
  stage = 'backup data restore';
  psql(database, 'SET session_replication_role = replica;\n' + restoredText);
  const restoredTables = tables.filter(t => !skipped.has(t.schema + '.' + t.table));
  const queries = restoredTables.map(({ schema: s, table: t }) =>
    `SELECT '${s}.${t}' AS name, count(*)::text AS count FROM "${s}"."${t}"`);
  const result = local(['psql', '-X', '-A', '-t', '-v', 'ON_ERROR_STOP=1', '-U', 'supabase_admin', '-d', database,
    '-c', `SELECT json_object_agg(name, count) FROM (${queries.join(' UNION ALL ')}) q`]).toString().trim();
  const counts = JSON.parse(result);
  if (restoredTables.some(t => Number(counts[t.schema + '.' + t.table]) !== t.count)) {
    throw new Error('Restored row counts differ from the export');
  }
  console.log('Local data restore verified. Tables:', restoredTables.length, 'Empty tables absent locally:',
    skipped.size, 'Compatibility columns added:', additions.length);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally {
  if (database && /^cn_restore_verify_[a-f0-9]{16}$/.test(database)) {
    try { local(['dropdb', '-U', 'supabase_admin', '--if-exists', database]); }
    catch { console.error('Temporary database cleanup failed:', database); process.exitCode = 1; }
  }
}
