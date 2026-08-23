import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildPack } from '../tooling/pack-builder.js';
import { validateReleasePayloads } from '../tooling/release-payload.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const validPack = path.resolve(here, '..');

async function jsonFile(root: string, name: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(root, name), 'utf8')) as unknown;
}

test('release payload validation enforces generated URNs and manifest consistency', async (t) => {
  const output = await mkdtemp(path.join(os.tmpdir(), 'canon-pack-payload-'));
  t.after(async () => rm(output, { recursive: true, force: true }));
  const artifact = await buildPack(validPack, output);
  const payloads = {
    manifest: await jsonFile(artifact, 'manifest.json'),
    compatibility: await jsonFile(artifact, 'compatibility.json'),
    pack: await jsonFile(artifact, 'data/pack.json'),
    sources: await jsonFile(artifact, 'data/sources.json'),
    containers: await jsonFile(artifact, 'data/containers.json'),
    watchables: await jsonFile(artifact, 'data/watchables.json'),
    memberships: await jsonFile(artifact, 'data/memberships.json'),
    relationships: await jsonFile(artifact, 'data/relationships.json'),
  };

  assert.deepEqual(await validateReleasePayloads(payloads), []);

  const invalidWatchables = structuredClone(payloads.watchables) as Array<Record<string, unknown>>;
  invalidWatchables[0]!.canonicalUrn = 'urn:watch-tracker:invalid';
  const urnIssues = await validateReleasePayloads({ ...payloads, watchables: invalidWatchables });
  assert.ok(urnIssues.some((issue) => issue.code === 'release-payload.canonical-urn'));

  const invalidManifest = {
    ...(payloads.manifest as Record<string, unknown>),
    packVersion: '9.9.9',
  };
  const manifestIssues = await validateReleasePayloads({ ...payloads, manifest: invalidManifest });
  assert.ok(manifestIssues.some((issue) => issue.code === 'release-payload.manifest-mismatch'));
});
