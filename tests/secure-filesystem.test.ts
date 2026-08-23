import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { openAnchoredDirectory, readRegularFile } from '../tooling/secure-filesystem.js';

test('descriptor anchoring survives replacement of the original directory pathname', async (t) => {
  const parent = await mkdtemp(path.join(os.tmpdir(), 'canon-pack-anchor-'));
  t.after(async () => rm(parent, { recursive: true, force: true }));
  const approved = path.join(parent, 'approved');
  const moved = path.join(parent, 'moved');
  const attacker = path.join(parent, 'attacker');
  await mkdir(approved);
  await mkdir(attacker);
  await writeFile(path.join(approved, 'value.txt'), 'approved');
  await writeFile(path.join(attacker, 'value.txt'), 'attacker');

  const directory = await openAnchoredDirectory(approved);
  try {
    await rename(approved, moved);
    await symlink(attacker, approved, 'dir');
    assert.equal((await readRegularFile(directory, 'value.txt')).toString('utf8'), 'approved');
  } finally {
    await directory.handle.close();
  }
});
