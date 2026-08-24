import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { access, appendFile, mkdir, mkdtemp, readFile, readdir, rename, rm, symlink, watch, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';

import { buildPack } from '../tooling/pack-builder.js';
import { canonicalJson } from '../tooling/canonical-json.js';
import { verifyRelease } from '../tooling/release-verifier.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const validPack = path.resolve(here, '..');
const expectedFiles = [
  'checksums.json',
  'compatibility.json',
  'data/containers.json',
  'data/memberships.json',
  'data/pack.json',
  'data/relationships.json',
  'data/sources.json',
  'data/watchable-types.json',
  'data/watchables.json',
  'inventory.json',
  'manifest.json',
];

async function tempDirectory(t: TestContext): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'canon-pack-build-'));
  t.after(async () => rm(directory, { recursive: true, force: true }));
  return directory;
}

async function regularFiles(root: string, relative = ''): Promise<string[]> {
  const directory = path.join(root, relative);
  const files: string[] = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const child = path.posix.join(relative, entry.name);
    if (entry.isDirectory()) files.push(...(await regularFiles(root, child)));
    else files.push(child);
  }
  return files.sort();
}

async function artifactBytes(root: string): Promise<Map<string, Buffer>> {
  const result = new Map<string, Buffer>();
  for (const file of await regularFiles(root)) {
    result.set(file, await readFile(path.join(root, file)));
  }
  return result;
}

async function rewriteControls(root: string): Promise<void> {
  const payloadPaths = (await regularFiles(root)).filter(
    (file) => file !== 'inventory.json' && file !== 'checksums.json',
  );
  const inventory = {
    files: await Promise.all(
      payloadPaths.map(async (file) => ({
        bytes: (await readFile(path.join(root, file))).length,
        mediaType: 'application/json',
        path: file,
      })),
    ),
  };
  inventory.files.sort((left, right) => left.path.localeCompare(right.path));
  await writeFile(path.join(root, 'inventory.json'), canonicalJson(inventory));
  const checksumPaths = [...payloadPaths, 'inventory.json'].sort();
  const checksums = {
    algorithm: 'sha256',
    files: await Promise.all(
      checksumPaths.map(async (file) => ({
        path: file,
        sha256: createHash('sha256').update(await readFile(path.join(root, file))).digest('hex'),
      })),
    ),
  };
  await writeFile(path.join(root, 'checksums.json'), canonicalJson(checksums));
}

test('buildPack produces byte-identical independently verifiable releases', async (t) => {
  const firstOutput = await tempDirectory(t);
  const secondOutput = await tempDirectory(t);

  const firstArtifact = await buildPack(validPack, firstOutput);
  const secondArtifact = await buildPack(validPack, secondOutput);

  assert.equal(path.basename(firstArtifact), 'lantern-vale-0.2.1');
  assert.deepEqual(await regularFiles(firstArtifact), expectedFiles);
  assert.deepEqual(await artifactBytes(firstArtifact), await artifactBytes(secondArtifact));

  const verification = await verifyRelease(firstArtifact);
  assert.equal(verification.ok, true, verification.ok ? undefined : JSON.stringify(verification.issues));
  if (verification.ok) {
    assert.equal(verification.files.size, 11);
    assert.deepEqual(
      verification.files.get('manifest.json'),
      await readFile(path.join(firstArtifact, 'manifest.json')),
    );
  }

  const manifest = JSON.parse(await readFile(path.join(firstArtifact, 'manifest.json'), 'utf8')) as Record<string, unknown>;
  assert.equal(manifest.contractVersion, '0.2.0');
  assert.equal(Object.hasOwn(manifest, 'builtAt'), false);

  const watchables = JSON.parse(await readFile(path.join(firstArtifact, 'data/watchables.json'), 'utf8')) as Array<Record<string, unknown>>;
  assert.equal(
    watchables[0]?.canonicalUrn,
    `urn:watch-tracker:canon-pack:01954123-0000-7000-8000-000000000001:entity:${watchables[0]?.id as string}`,
  );
});

test('verifyRelease rejects changed bytes and unlisted files', async (t) => {
  const tamperedOutput = await tempDirectory(t);
  const tamperedArtifact = await buildPack(validPack, tamperedOutput);
  await appendFile(path.join(tamperedArtifact, 'data/watchables.json'), ' ');
  const tampered = await verifyRelease(tamperedArtifact);
  assert.equal(tampered.ok, false);
  if (!tampered.ok) {
    assert.ok(tampered.issues.some((issue) => issue.code === 'checksum.mismatch'));
  }

  const extraOutput = await tempDirectory(t);
  const extraArtifact = await buildPack(validPack, extraOutput);
  await writeFile(path.join(extraArtifact, 'data/unlisted.json'), '{}\n');
  const extra = await verifyRelease(extraArtifact);
  assert.equal(extra.ok, false);
  if (!extra.ok) {
    assert.ok(extra.issues.some((issue) => issue.code === 'release.unlisted-file'));
  }
});

test('verifyRelease rejects self-consistent extra payloads and unsorted records', async (t) => {
  const extraOutput = await tempDirectory(t);
  const extraArtifact = await buildPack(validPack, extraOutput);
  await writeFile(path.join(extraArtifact, 'data/extra.json'), '{}\n');
  await rewriteControls(extraArtifact);
  const extra = await verifyRelease(extraArtifact);
  assert.equal(extra.ok, false);
  if (!extra.ok) {
    assert.ok(extra.issues.some((issue) => issue.code === 'release.unlisted-file'));
  }

  const reorderedOutput = await tempDirectory(t);
  const reorderedArtifact = await buildPack(validPack, reorderedOutput);
  const watchablesPath = path.join(reorderedArtifact, 'data/watchables.json');
  const watchables = JSON.parse(await readFile(watchablesPath, 'utf8')) as unknown[];
  await writeFile(watchablesPath, canonicalJson(watchables.reverse()));
  await rewriteControls(reorderedArtifact);
  const reordered = await verifyRelease(reorderedArtifact);
  assert.equal(reordered.ok, false);
  if (!reordered.ok) {
    assert.ok(reordered.issues.some((issue) => issue.code === 'release-payload.record-order'));
  }
});

test('verifyRelease rejects symlinked roots and payload replacements', async (t) => {
  const rootOutput = await tempDirectory(t);
  const rootArtifact = await buildPack(validPack, rootOutput);
  const linkedRoot = path.join(rootOutput, 'linked-release');
  await symlink(rootArtifact, linkedRoot, 'dir');
  const rootResult = await verifyRelease(linkedRoot);
  assert.equal(rootResult.ok, false);
  if (!rootResult.ok) {
    assert.ok(rootResult.issues.some((issue) => issue.code === 'release.unreadable'));
  }

  const payloadOutput = await tempDirectory(t);
  const payloadArtifact = await buildPack(validPack, payloadOutput);
  const outside = path.join(payloadOutput, 'outside.json');
  await writeFile(outside, '[]\n');
  const watchables = path.join(payloadArtifact, 'data/watchables.json');
  await rm(watchables);
  await symlink(outside, watchables);
  const payloadResult = await verifyRelease(payloadArtifact);
  assert.equal(payloadResult.ok, false);
  if (!payloadResult.ok) {
    assert.ok(payloadResult.issues.some((issue) => issue.code === 'release.unsafe-entry'));
  }
});

test('buildPack never replaces an existing destination', async (t) => {
  const output = await tempDirectory(t);
  const destination = path.join(output, 'lantern-vale-0.2.1');
  await mkdir(destination);
  await writeFile(path.join(destination, 'marker.txt'), 'preserve');
  await assert.rejects(buildPack(validPack, output), /already exists/);
  assert.equal(await readFile(path.join(destination, 'marker.txt'), 'utf8'), 'preserve');
});

test('buildPack rejects destination entry replacement during construction', async (t) => {
  const output = await tempDirectory(t);
  const destination = path.join(output, 'lantern-vale-0.2.1');
  const moved = path.join(output, 'moved-artifact');
  const controller = new AbortController();
  const events = watch(output, { signal: controller.signal });
  const replacement = (async () => {
    for await (const event of events) {
      if (event.filename !== 'lantern-vale-0.2.1') continue;
      try {
        await rename(destination, moved);
        await mkdir(destination);
        await writeFile(path.join(destination, 'marker.txt'), 'replacement');
        return;
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      }
    }
  })();

  const build = buildPack(validPack, output).then(
    (artifactPath) => ({ ok: true as const, artifactPath }),
    (error: unknown) => ({ ok: false as const, error }),
  );
  try {
    await replacement;
    const outcome = await build;
    if (!('error' in outcome)) {
      assert.fail(`build unexpectedly succeeded at ${outcome.artifactPath}`);
    }
    assert.match(
      String(outcome.error),
      /ENOENT|destination identity changed|destination moved|not empty/,
    );
    assert.equal(await readFile(path.join(destination, 'marker.txt'), 'utf8'), 'replacement');
  } finally {
    controller.abort();
  }
});

test('buildPack fails if the output-root pathname is replaced', async (t) => {
  const parent = await tempDirectory(t);
  const output = path.join(parent, 'output');
  const moved = path.join(parent, 'moved-output');
  const attacker = path.join(parent, 'attacker');
  await mkdir(output);
  await mkdir(attacker);

  const build = buildPack(validPack, output);
  const destination = path.join(output, 'lantern-vale-0.2.1');
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    try {
      await access(destination);
      break;
    } catch {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }
  await access(destination);
  await rename(output, moved);
  await symlink(attacker, output, 'dir');

  await assert.rejects(build, /Output directory identity changed|symbolic link|ELOOP/);
  assert.deepEqual(await readdir(attacker), []);
  const movedArtifact = path.join(moved, 'lantern-vale-0.2.1');
  const verification = await verifyRelease(movedArtifact);
  assert.equal(verification.ok, true, verification.ok ? undefined : JSON.stringify(verification.issues));
});
