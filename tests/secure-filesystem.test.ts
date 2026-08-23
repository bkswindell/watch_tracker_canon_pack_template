import assert from 'node:assert/strict';
import { appendFile, mkdtemp, mkdir, open, rename, rm, symlink, writeFile } from 'node:fs/promises';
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

test('bounded descriptor reads reject a file that grows while it is consumed', { concurrency: false }, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'canon-pack-read-race-'));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const file = path.join(root, 'value.txt');
  await writeFile(file, 'approved');
  const directory = await openAnchoredDirectory(root);
  const probe = await open(file, 'r');
  const prototype = Object.getPrototypeOf(probe) as {
    read: (...arguments_: unknown[]) => Promise<{ bytesRead: number }>;
  };
  await probe.close();
  const originalRead = prototype.read;
  let grew = false;
  prototype.read = async function (...arguments_: unknown[]) {
    const result = await originalRead.apply(this, arguments_);
    if (!grew && result.bytesRead > 0) {
      grew = true;
      await appendFile(file, '!');
    }
    return result;
  };
  try {
    await assert.rejects(readRegularFile(directory, 'value.txt', 32), /size changed while being read/i);
  } finally {
    prototype.read = originalRead;
    await directory.handle.close();
  }
});

test('bounded descriptor reads never exceed per-file or total budgets during concurrent growth', { concurrency: false }, async (t) => {
  for (const testCase of [
    { name: 'per-file', maximumBytes: 1, remainingTotalBytes: 8 },
    { name: 'total', maximumBytes: 8, remainingTotalBytes: 1 },
  ]) {
    await t.test(testCase.name, async (t) => {
      const root = await mkdtemp(path.join(os.tmpdir(), `canon-pack-read-${testCase.name}-budget-`));
      t.after(async () => rm(root, { recursive: true, force: true }));
      const file = path.join(root, 'value.txt');
      await writeFile(file, 'a');
      const directory = await openAnchoredDirectory(root);
      const descriptor = await open(file, 'r');
      const prototype = Object.getPrototypeOf(descriptor) as {
        read: (...arguments_: unknown[]) => Promise<{ bytesRead: number }>;
      };
      await descriptor.close();
      const originalRead = prototype.read;
      let bytesRead = 0;
      let grew = false;
      prototype.read = async function (...arguments_: unknown[]) {
        const result = await originalRead.apply(this, arguments_);
        bytesRead += result.bytesRead;
        if (!grew && result.bytesRead > 0) {
          grew = true;
          await appendFile(file, 'b');
        }
        return result;
      };
      try {
        await assert.rejects(
          readRegularFile(
            directory,
            'value.txt',
            testCase.maximumBytes,
            testCase.remainingTotalBytes,
          ),
          /byte limit|changed while being read/i,
        );
        assert.ok(
          bytesRead <= testCase.maximumBytes,
          `read ${bytesRead} bytes with a ${testCase.maximumBytes}-byte per-file budget`,
        );
        assert.ok(
          bytesRead <= testCase.remainingTotalBytes,
          `read ${bytesRead} bytes with a ${testCase.remainingTotalBytes}-byte total budget`,
        );
      } finally {
        prototype.read = originalRead;
        await directory.handle.close();
      }
    });
  }
});

test('bounded descriptor reads reject a later file before capturing beyond the remaining total budget', { concurrency: false }, async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'canon-pack-read-total-budget-'));
  t.after(async () => rm(root, { recursive: true, force: true }));
  await writeFile(path.join(root, 'first.txt'), '123456');
  await writeFile(path.join(root, 'later.txt'), 'abcdef');
  const directory = await openAnchoredDirectory(root);
  const probe = await open(path.join(root, 'later.txt'), 'r');
  const prototype = Object.getPrototypeOf(probe) as {
    read: (...arguments_: unknown[]) => Promise<{ bytesRead: number }>;
  };
  await probe.close();
  const originalRead = prototype.read;
  let laterBytesRead = 0;
  try {
    const first = await readRegularFile(directory, 'first.txt', 100, 10);
    assert.equal(first.length, 6);
    prototype.read = async function (...arguments_: unknown[]) {
      const result = await originalRead.apply(this, arguments_);
      laterBytesRead += result.bytesRead;
      return result;
    };
    await assert.rejects(
      readRegularFile(directory, 'later.txt', 100, 10 - first.length),
      /total-byte limit/i,
    );
    assert.equal(laterBytesRead, 0, 'the later file must fail before any payload bytes are captured');
  } finally {
    prototype.read = originalRead;
    await directory.handle.close();
  }
});
