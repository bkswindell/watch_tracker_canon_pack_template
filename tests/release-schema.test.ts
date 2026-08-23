import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildPack } from '../tooling/pack-builder.js';
import { validateReleaseControls } from '../tooling/release-schema.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const validPack = path.resolve(here, '..');

async function jsonFile(root: string, name: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(root, name), 'utf8')) as unknown;
}

test('release control schema accepts generated controls and rejects an incomplete manifest', async (t) => {
  const output = await mkdtemp(path.join(os.tmpdir(), 'canon-pack-schema-'));
  t.after(async () => rm(output, { recursive: true, force: true }));
  const artifact = await buildPack(validPack, output);
  const controls = {
    manifest: await jsonFile(artifact, 'manifest.json'),
    compatibility: await jsonFile(artifact, 'compatibility.json'),
    inventory: await jsonFile(artifact, 'inventory.json'),
    checksums: await jsonFile(artifact, 'checksums.json'),
  };

  assert.deepEqual(await validateReleaseControls(controls), []);

  const invalidManifest = { ...(controls.manifest as Record<string, unknown>) };
  delete invalidManifest.packId;
  const issues = await validateReleaseControls({ ...controls, manifest: invalidManifest });
  assert.ok(issues.some((issue) => issue.code === 'release-schema.required'));
});
