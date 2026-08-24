import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';

import { verifyCurrentExample } from '../scripts/verify-current-example.js';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

test('current example is derived from the editable Pack identity and byte-identical', async () => {
  const pack = await readFile(resolve(repositoryRoot, 'src/pack.yaml'), 'utf8');
  const slug = /^slug: (.+)$/m.exec(pack)?.[1];
  const version = /^version: (.+)$/m.exec(pack)?.[1];

  assert.ok(slug);
  assert.ok(version);
  assert.equal(await verifyCurrentExample(repositoryRoot), `${slug}-${version}`);
});