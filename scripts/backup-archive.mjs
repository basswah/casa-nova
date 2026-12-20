import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { gzipSync, gunzipSync } from 'node:zlib';

const magic = Buffer.from('CNBACK01');
const digest = data => createHash('sha256').update(data).digest('hex');

export function packBackup(entries, key) {
  if (key.length !== 32) throw new Error('Expected a 32-byte key');
  const seen = new Set();
  const records = entries.map(({ name, data, ...metadata }) => {
    if (!name || seen.has(name) || !Buffer.isBuffer(data)) throw new Error('Invalid backup entry');
    seen.add(name);
    return { name, ...metadata, sha256: digest(data), data: data.toString('base64') };
  });
  const compressed = gzipSync(Buffer.from(JSON.stringify({ version: 1, records })));
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(compressed), cipher.final()]);
  return Buffer.concat([magic, iv, cipher.getAuthTag(), encrypted]);
}

export function unpackBackup(archive, key) {
  if (key.length !== 32 || archive.length < 36 || !archive.subarray(0, 8).equals(magic)) {
    throw new Error('Invalid backup format');
  }
  const decipher = createDecipheriv('aes-256-gcm', key, archive.subarray(8, 20));
  decipher.setAuthTag(archive.subarray(20, 36));
  const compressed = Buffer.concat([decipher.update(archive.subarray(36)), decipher.final()]);
  const payload = JSON.parse(gunzipSync(compressed, { maxOutputLength: 512 * 1024 * 1024 }).toString());
  if (payload.version !== 1 || !Array.isArray(payload.records)) throw new Error('Invalid backup manifest');
  const seen = new Set();
  const entries = payload.records.map(({ name, data, sha256, ...metadata }) => {
    const bytes = Buffer.from(data, 'base64');
    if (!name || seen.has(name) || digest(bytes) !== sha256) throw new Error('Invalid backup entry');
    seen.add(name);
    return { name, data: bytes, ...metadata };
  });
  return { entries };
}
