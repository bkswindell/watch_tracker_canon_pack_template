import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { validatePack } from '../tooling/pack-validator.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const validPack = path.resolve(here, '..');

async function copyValidPack(t: TestContext): Promise<string> {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'canon-pack-types-'));
  const packRoot = path.join(tempRoot, 'pack');
  await cp(validPack, packRoot, { recursive: true });
  t.after(async () => rm(tempRoot, { recursive: true, force: true }));
  return packRoot;
}

async function expectIssue(packRoot: string, code: string): Promise<void> {
  const result = await validatePack(packRoot);
  assert.equal(result.ok, false, `expected ${code} but Pack was accepted`);
  if (!result.ok) {
    assert.ok(result.issues.some((issue) => issue.code === code), JSON.stringify(result.issues));
  }
}

test('declares built-in and custom Watchable Types and resolves every Watchable by ID', async () => {
  const result = await validatePack(validPack);
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.issues));
  if (!result.ok) return;

  assert.deepEqual(
    result.pack.watchableTypes.map((record) => record.code).sort(),
    ['episode', 'lantern-signal', 'movie', 'short', 'special'],
  );
  const typeIds = new Set(result.pack.watchableTypes.map((record) => record.id));
  assert.ok(result.pack.watchables.every((record) => typeIds.has(record.watchableTypeId)));
  const echoLine = result.pack.watchables.find((record) => record.slug === 'the-echo-line');
  const customType = result.pack.watchableTypes.find((record) => record.code === 'lantern-signal');
  assert.equal(echoLine?.watchableTypeId, customType?.id);
});

test('Watchable Type codes do not occupy the Container and Watchable slug namespace', async (t) => {
  const packRoot = await copyValidPack(t);
  const watchablePath = path.join(packRoot, 'src/watchables/first-light.yaml');
  const source = await readFile(watchablePath, 'utf8');
  await writeFile(watchablePath, source.replace('slug: lantern-vale-first-light', 'slug: movie'));
  const result = await validatePack(packRoot);
  assert.equal(result.ok, true, result.ok ? undefined : JSON.stringify(result.issues));
});

test('rejects a dangling Watchable Type reference', async (t) => {
  const packRoot = await copyValidPack(t);
  const watchablePath = path.join(packRoot, 'src/watchables/echo-line.yaml');
  const source = await readFile(watchablePath, 'utf8');
  await writeFile(
    watchablePath,
    source.replace(
      /watchableTypeId: [^\n]+/,
      'watchableTypeId: 01954123-0000-7000-8000-000000009999',
    ),
  );
  await expectIssue(packRoot, 'watchable-type.missing-reference');
});

test('rejects duplicate Watchable Type codes', async (t) => {
  const packRoot = await copyValidPack(t);
  const typePath = path.join(packRoot, 'src/watchable-types/lantern-signal.yaml');
  const source = await readFile(typePath, 'utf8');
  await writeFile(typePath, source.replace('code: lantern-signal', 'code: episode'));
  await expectIssue(packRoot, 'watchable-type.duplicate-code');
});

test('requires every built-in Watchable Type declaration', async (t) => {
  const packRoot = await copyValidPack(t);
  await rm(path.join(packRoot, 'src/watchable-types/short.yaml'));
  await expectIssue(packRoot, 'watchable-type.missing-built-in');
});

test('legacy fixed Watchable kind is rejected by the closed schema', async (t) => {
  const packRoot = await copyValidPack(t);
  const watchablePath = path.join(packRoot, 'src/watchables/echo-line.yaml');
  const source = await readFile(watchablePath, 'utf8');
  await writeFile(watchablePath, source.replace(/watchableTypeId: ([^\n]+)/, 'kind: episode'));
  await expectIssue(packRoot, 'schema.required');
});
