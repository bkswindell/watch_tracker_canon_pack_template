import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { validatePack, validatePackDocument } from '../tooling/pack-validator.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const validPack = path.resolve(here, '..');

test('validatePack accepts the complete minimal fake Pack', async () => {
  const result = await validatePack(validPack);

  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.issues));
  if (!result.ok) return;

  assert.equal(result.pack.contractVersion, '0.2.0');
  assert.equal(result.pack.sources.length, 1);
  assert.equal(result.pack.containers.length, 2);
  assert.deepEqual(
    result.pack.watchableTypes.map((record) => record.code).sort(),
    ['episode', 'lantern-signal', 'movie', 'short', 'special'],
  );
  assert.equal(result.pack.watchables.length, 5);
  assert.equal(result.pack.memberships.length, 6);
  assert.deepEqual(
    result.pack.relationships.map((record) => record.type).sort(),
    ['optional-connection', 'recommended', 'required', 'sequence'],
  );
});

test('validatePackDocument rejects malformed SemVer and compatibility ranges', async () => {
  const source = await validatePack(validPack);
  assert.equal(source.ok, true);
  if (!source.ok) return;

  const invalidVersion = structuredClone(source.pack);
  invalidVersion.pack.version = '1.0.0-..';
  const versionResult = await validatePackDocument(invalidVersion);
  assert.equal(versionResult.ok, false);

  const invalidRange = structuredClone(source.pack);
  invalidRange.pack.compatibility.coreSchema = 'not-a-range';
  const rangeResult = await validatePackDocument(invalidRange);
  assert.equal(rangeResult.ok, false);
});
