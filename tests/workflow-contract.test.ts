import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workflowPath = resolve(repositoryRoot, '.github/workflows/validate.yml');

test('validation workflow derives the current artifact identity from source', async () => {
  const workflow = await readFile(workflowPath, 'utf8');

  assert.match(
    workflow,
    /- name: Verify current committed fake release\n\s+run: npm run verify:example\n/,
  );
  assert.doesNotMatch(
    workflow,
    /examples\/lantern-vale-0\.2\.1|dist\/lantern-vale-0\.2\.1/,
  );
});
