import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { packBackup, unpackBackup } from './backup-archive.mjs';

test('encrypted backup round trips and rejects tampering or a wrong key', () => {
  const key = randomBytes(32);
  const entries = [{ name: 'sql/schema.sql', data: Buffer.from('CREATE TABLE example(id int);') }];
  const archive = packBackup(entries, key);
  assert.deepEqual(unpackBackup(archive, key).entries, entries);
  assert.throws(() => unpackBackup(archive, randomBytes(32)));
  const corrupted = Buffer.from(archive);
  corrupted[corrupted.length - 1] ^= 1;
  assert.throws(() => unpackBackup(corrupted, key));
});
