import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { constants } from 'node:fs';
import { copyFile, mkdir, readFile, readdir, lstat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const manifestPath = path.join(root, 'docs/release-candidate-manifest.json');
const rootFiles = new Set([
  '.gitignore', 'AI_RULES.md', 'AI_WORKFLOW.md', 'DESIGN.md', 'PRODUCT.md',
  'package.json', 'package-lock.json', 'index.html', 'eslint.config.js',
  'vite.config.ts', 'playwright.config.ts', 'netlify.toml', 'vercel.json',
  'supabase/config.toml', 'supabase/SECURITY.md',
]);
const included = name => rootFiles.has(name) || /^tsconfig[^/]*\.json$/.test(name)
  || /^(src|public|e2e|scripts|supabase\/(migrations|functions|tests)|\.github\/workflows)\//.test(name);
const sensitive = name => name.split('/').some(part => part.startsWith('.env')
  || /^(\.git|node_modules|\.temp|\.branches|\.security)$/.test(part))
  || /\.(pem|key|p12|pfx|dump|backup)$/i.test(name);
const hash = data => createHash('sha256').update(data).digest('hex');
const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const digest = files => hash(JSON.stringify(files));

async function collect() {
  const names = [...new Set(git(['ls-files', '-z', '--cached', '--others', '--exclude-standard'])
    .split('\0').filter(name => name && included(name) && !sensitive(name)))].sort(compare);
  const files = [];
  for (const name of names) {
    const full = path.join(root, name);
    const stat = await lstat(full).catch(error => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (!stat) continue; // A tracked deletion is absent from the candidate.
    if (!stat.isFile()) throw new Error(`Unsupported release input: ${name}`);
    files.push({ path: name, sha256: hash(await readFile(full)) });
  }
  return files;
}

async function walk(directory, prefix = '') {
  const names = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const name = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) names.push(...await walk(path.join(directory, entry.name), name));
    else if (entry.isFile()) names.push(name);
    else throw new Error(`Unsupported snapshot entry: ${name}`);
  }
  return names.sort(compare);
}

async function verifySnapshot(manifest) {
  if (!/^[a-f0-9]{64}$/.test(manifest.digest) || digest(manifest.files) !== manifest.digest)
    throw new Error('Invalid manifest digest');
  const source = path.join(root, 'release-candidates', manifest.digest, 'source');
  const actual = await walk(source);
  if (JSON.stringify(actual) !== JSON.stringify(manifest.files.map(file => file.path)))
    throw new Error('Snapshot file list differs from manifest');
  for (const file of manifest.files) {
    if (hash(await readFile(path.join(source, file.path))) !== file.sha256)
      throw new Error(`Snapshot hash mismatch: ${file.path}`);
  }
  return source;
}

async function main(mode) {
  if (mode === 'create') {
    const files = await collect();
    const manifest = { format: 1, digest: digest(files), baseCommit: git(['rev-parse', 'HEAD']).trim(), files };
    const directory = path.join(root, 'release-candidates', manifest.digest);
    const source = path.join(directory, 'source');
    let exists = true;
    try { await lstat(source); } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      exists = false;
    }
    if (!exists) {
      await mkdir(source, { recursive: true });
      for (const file of files) {
        const destination = path.join(source, file.path);
        await mkdir(path.dirname(destination), { recursive: true });
        await copyFile(path.join(root, file.path), destination, constants.COPYFILE_EXCL);
      }
    }
    await verifySnapshot(manifest);
    await writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
    await writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    console.log(`Created ${manifest.digest} (${files.length} files)`);
  } else if (mode === 'verify' || mode === 'check') {
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    if (mode === 'verify') await verifySnapshot(manifest);
    else if (digest(await collect()) !== manifest.digest) throw new Error('Working tree differs from candidate');
    console.log(`${mode} OK: ${manifest.digest} (${manifest.files.length} files)`);
  } else throw new Error('Usage: node scripts/prepare-release-candidate.mjs create|verify|check');
}

main(process.argv[2]).catch(error => { console.error(error.message); process.exitCode = 1; });
