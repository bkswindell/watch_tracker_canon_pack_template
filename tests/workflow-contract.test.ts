import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const workflowPath = resolve(repositoryRoot, '.github/workflows/validate.yml');

test('validation workflow compares the current Canon Pack 0.2.1 artifact', async () => {
  const workflow = await readFile(workflowPath, 'utf8');

  assert.match(
    workflow,
    /- name: Confirm byte-identical artifact\n\s+run: diff -r examples\/lantern-vale-0\.2\.1 dist\/lantern-vale-0\.2\.1\n/,
  );
  assert.doesNotMatch(
    workflow,
    /- name: Confirm byte-identical artifact\n\s+run: diff -r examples\/lantern-vale-0\.2\.0 dist\/lantern-vale-0\.2\.0\n/,
  );
});
