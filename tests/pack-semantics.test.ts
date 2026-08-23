import assert from 'node:assert/strict';
import { copyFile, cp, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { validatePack } from '../tooling/pack-validator.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const validPack = path.resolve(here, '..');
const invalidFixtures = path.resolve(here, 'fixtures/invalid');

async function copyValidPack(t: TestContext): Promise<string> {
  const tempRoot = await mkdtemp(path.join(os.tmpdir(), 'canon-pack-test-'));
  const packRoot = path.join(tempRoot, 'pack');
  await cp(validPack, packRoot, { recursive: true });
  t.after(async () => rm(tempRoot, { recursive: true, force: true }));
  return packRoot;
}

async function expectIssue(packRoot: string, code: string): Promise<void> {
  const result = await validatePack(packRoot);
  if (result.ok) {
    assert.fail(`expected ${code} but Pack was accepted`);
  }
  assert.ok(result.issues.some((issue) => issue.code === code), JSON.stringify(result.issues));
}

test('rejects duplicate IDs across record collections', async (t) => {
  const packRoot = await copyValidPack(t);
  await copyFile(
    path.join(invalidFixtures, 'duplicate-id.yaml'),
    path.join(packRoot, 'src/watchables/echo-line.yaml'),
  );
  await expectIssue(packRoot, 'identity.duplicate-id');
});

test('rejects relationships with missing Watchable endpoints', async (t) => {
  const packRoot = await copyValidPack(t);
  await copyFile(
    path.join(invalidFixtures, 'dangling-relationship.yaml'),
    path.join(packRoot, 'src/relationships/movie-special.yaml'),
  );
  await expectIssue(packRoot, 'relationship.missing-endpoint');
});

test('rejects cycles across required and sequence relationships', async (t) => {
  const packRoot = await copyValidPack(t);
  await copyFile(
    path.join(invalidFixtures, 'relationship-cycle.yaml'),
    path.join(packRoot, 'src/relationships/invalid-cycle.yaml'),
  );
  await expectIssue(packRoot, 'relationship.cycle');
});

test('rejects provenance that references an unknown source', async (t) => {
  const packRoot = await copyValidPack(t);
  await copyFile(
    path.join(invalidFixtures, 'unknown-provenance-source.yaml'),
    path.join(packRoot, 'src/containers/signals-series.yaml'),
  );
  await expectIssue(packRoot, 'provenance.missing-source');
});

test('rejects Series records as membership members', async (t) => {
  const packRoot = await copyValidPack(t);
  await copyFile(
    path.join(invalidFixtures, 'series-as-member.yaml'),
    path.join(packRoot, 'src/memberships/season-series.yaml'),
  );
  await expectIssue(packRoot, 'membership.invalid-member-kind');
});

test('rejects symlinks and unrecognized files in the authoring tree', async (t) => {
  const rootTarget = await copyValidPack(t);
  const linkedRoot = path.join(path.dirname(rootTarget), 'linked-pack');
  await symlink(rootTarget, linkedRoot, 'dir');
  await expectIssue(linkedRoot, 'authoring.load');

  const symlinkPack = await copyValidPack(t);
  await symlink(
    path.join(symlinkPack, 'src/watchables/first-light.yaml'),
    path.join(symlinkPack, 'src/watchables/linked.yaml'),
  );
  await expectIssue(symlinkPack, 'authoring.load');

  const extraFilePack = await copyValidPack(t);
  await writeFile(path.join(extraFilePack, 'src/watchables/notes.txt'), 'not Pack data\n');
  await expectIssue(extraFilePack, 'authoring.load');
});
