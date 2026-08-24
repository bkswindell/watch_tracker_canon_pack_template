import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import assert from 'node:assert/strict';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const erdReadmePath = resolve(repositoryRoot, 'docs/erd/README.md');
const erdDbmlPath = resolve(repositoryRoot, 'docs/erd/canon-pack-0.2.dbml');

 test('documents the current Canon Pack 0.2 logical ERD without relabeling 0.1 history', async () => {
  const [readme, dbml] = await Promise.all([
    readFile(erdReadmePath, 'utf8'),
    readFile(erdDbmlPath, 'utf8'),
  ]);

  assert.match(readme, /Current projection: Canon Pack 0\.2/);
  assert.match(readme, /canon-pack-0\.2\.dbml/);
  assert.match(readme, /historical/i);
  assert.match(readme, /watchableTypeId/);

  for (const table of [
    'PACK',
    'SOURCE',
    'CONTAINER',
    'WATCHABLE_TYPE',
    'WATCHABLE',
    'MEMBERSHIP',
    'RELATIONSHIP',
  ]) {
    assert.match(dbml, new RegExp(`Table ${table} \\{`));
  }

  assert.match(dbml, /Table WATCHABLE_TYPE \{[\s\S]*?\n  id varchar\(36\) \[pk\]/);
  assert.match(dbml, /Table WATCHABLE \{[\s\S]*?\n  entity_id varchar\(36\) \[pk\][\s\S]*?\n  watchable_type_id varchar\(36\) \[not null\]/);
  assert.match(dbml, /Ref watchable_type_for_watchable: WATCHABLE\.watchable_type_id > WATCHABLE_TYPE\.id/);
  assert.match(dbml, /ENTITY_PROVENANCE/);
  assert.match(dbml, /WATCHABLE_TYPE_PROVENANCE/);
  assert.match(dbml, /Ref membership_member: MEMBERSHIP\.member_id > ENTITY\.id/);
  assert.match(dbml, /Ref relationship_prerequisite: RELATIONSHIP\.prerequisite_id > WATCHABLE\.entity_id/);
});
