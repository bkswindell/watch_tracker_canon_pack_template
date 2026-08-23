import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, link, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { buildPack, createReleasePayloads } from '../tooling/pack-builder.js';
import { canonicalJson } from '../tooling/canonical-json.js';
import { CONTRACT_LIMITS } from '../tooling/contract-limits.js';
import { compareCodeUnits } from '../tooling/deterministic-order.js';
import { loadPack } from '../tooling/pack-loader.js';
import { validatePackSemantics } from '../tooling/pack-semantics.js';
import { validateReleasePayloads } from '../tooling/release-payload.js';
import { verifyRelease } from '../tooling/release-verifier.js';
import { parseStrictJson } from '../tooling/strict-json.js';
import type {
  AuthoringPack,
  RelationshipRecord,
  WatchableRecord,
} from '../tooling/types.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const validPack = path.resolve(here, '..');
const execFileAsync = promisify(execFile);

async function temporary(t: TestContext, prefix: string): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => rm(root, { recursive: true, force: true }));
  return root;
}

async function copyPack(t: TestContext): Promise<string> {
  const root = await temporary(t, 'canon-pack-hostile-');
  const pack = path.join(root, 'pack');
  await mkdir(pack);
  await cp(path.join(validPack, 'canon-pack.config.yaml'), path.join(pack, 'canon-pack.config.yaml'));
  await cp(path.join(validPack, 'src'), path.join(pack, 'src'), { recursive: true });
  return pack;
}

async function rewriteReleasePayload(
  release: string,
  relativePath: string,
  value: unknown,
): Promise<void> {
  const payloadBytes = Buffer.from(canonicalJson(value));
  await writeFile(path.join(release, relativePath), payloadBytes);

  const inventoryPath = path.join(release, 'inventory.json');
  const inventory = JSON.parse(await readFile(inventoryPath, 'utf8')) as {
    files: Array<{ bytes: number; path: string }>;
  };
  const inventoryEntry = inventory.files.find((entry) => entry.path === relativePath);
  assert.ok(inventoryEntry);
  inventoryEntry.bytes = payloadBytes.length;
  const inventoryBytes = Buffer.from(canonicalJson(inventory));
  await writeFile(inventoryPath, inventoryBytes);

  const checksumsPath = path.join(release, 'checksums.json');
  const checksums = JSON.parse(await readFile(checksumsPath, 'utf8')) as {
    files: Array<{ path: string; sha256: string }>;
  };
  for (const [file, bytes] of [
    [relativePath, payloadBytes],
    ['inventory.json', inventoryBytes],
  ] as const) {
    const checksum = checksums.files.find((entry) => entry.path === file);
    assert.ok(checksum);
    checksum.sha256 = createHash('sha256').update(bytes).digest('hex');
  }
  await writeFile(checksumsPath, canonicalJson(checksums));
}

async function hardLinkOrSkip(
  t: TestContext,
  source: string,
  destination: string,
): Promise<boolean> {
  try {
    await link(source, destination);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'EPERM' || code === 'EOPNOTSUPP' || code === 'EXDEV' || code === 'ENOSYS') {
      t.skip(`hard links unavailable: ${code}`);
      return false;
    }
    throw error;
  }
  return true;
}

test('strict JSON rejects duplicate keys at the top level and when nested', () => {
  assert.throws(() => parseStrictJson('{"id":1,"id":2}'), /duplicate key.*id/i);
  assert.throws(() => parseStrictJson('{"outer":{"id":1,"id":2}}'), /duplicate key.*id/i);
});

test('strict JSON enforces bounded strings and nesting without wall-clock assumptions', () => {
  assert.throws(
    () => parseStrictJson(JSON.stringify('x'.repeat(CONTRACT_LIMITS.stringCodeUnits + 1))),
    /string.*limit/i,
  );
  const nested = '['.repeat(CONTRACT_LIMITS.nestingDepth + 1) + ']'.repeat(CONTRACT_LIMITS.nestingDepth + 1);
  assert.throws(() => parseStrictJson(nested), /nesting.*limit/i);
});

test('authoring loader rejects a file over the per-file byte limit before parsing', async (t) => {
  const pack = await copyPack(t);
  await writeFile(
    path.join(pack, 'src/pack.yaml'),
    Buffer.alloc(CONTRACT_LIMITS.authoring.perFileBytes + 1, 0x20),
  );
  await assert.rejects(loadPack(pack), /authoring.*per-file|file.*limit/i);
});

test('authoring loader enforces file-count and total-byte budgets before parsing', async (t) => {
  const countPack = await copyPack(t);
  const countDirectory = path.join(countPack, 'src/watchables');
  for (let index = 0; index < CONTRACT_LIMITS.authoring.fileCount; index += 1) {
    await writeFile(path.join(countDirectory, `budget-${index.toString().padStart(4, '0')}.txt`), '');
  }
  await assert.rejects(loadPack(countPack), /authoring file-count limit/i);

  const totalPack = await copyPack(t);
  const totalDirectory = path.join(totalPack, 'src/watchables');
  const chunk = Buffer.alloc(CONTRACT_LIMITS.authoring.perFileBytes, 0x20);
  const filesNeeded = Math.floor(CONTRACT_LIMITS.authoring.totalBytes / chunk.length) + 1;
  for (let index = 0; index < filesNeeded; index += 1) {
    await writeFile(path.join(totalDirectory, `total-${index.toString().padStart(3, '0')}.yaml`), chunk);
  }
  await assert.rejects(loadPack(totalPack), /authoring total-byte limit/i);
});

test('authoring loader fatally rejects malformed UTF-8 in config and collection YAML', async (t) => {
  const configPack = await copyPack(t);
  await writeFile(
    path.join(configPack, 'canon-pack.config.yaml'),
    Buffer.concat([
      Buffer.from('contractVersion: 0.2.0\nsourceDirectory: src\n# malformed: '),
      Buffer.from([0x80]),
      Buffer.from('\n'),
    ]),
  );
  await assert.rejects(loadPack(configPack), /invalid yaml.*canon-pack\.config\.yaml.*utf-?8/i);

  const collectionPack = await copyPack(t);
  await writeFile(
    path.join(collectionPack, 'src/sources/malformed-utf8.yaml'),
    Buffer.concat([Buffer.from('value: "before '), Buffer.from([0x80]), Buffer.from(' after"\n')]),
  );
  await assert.rejects(loadPack(collectionPack), /invalid yaml.*sources\/malformed-utf8\.yaml.*utf-?8/i);
});

test('authoring enumeration counts excess unsupported entries without materializing them', async (t) => {
  const pack = await copyPack(t);
  const collection = path.join(pack, 'src/watchables');
  for (let index = 0; index <= CONTRACT_LIMITS.authoring.fileCount; index += 1) {
    await mkdir(path.join(collection, `unsupported-${index.toString().padStart(5, '0')}`));
  }
  await assert.rejects(loadPack(pack), /authoring file-count limit/i);
});

test('authoring loader rejects hard-linked inputs', async (t) => {
  const pack = await copyPack(t);
  const source = path.join(pack, 'src/pack.yaml');
  const replacement = path.join(path.dirname(pack), 'pack-linked.yaml');
  if (!(await hardLinkOrSkip(t, source, replacement))) return;
  await rm(source);
  await link(replacement, source);
  await assert.rejects(loadPack(pack), /hard link|link count/i);
});

test('release verifier rejects hard-linked files', async (t) => {
  const output = await temporary(t, 'canon-pack-release-link-');
  const release = await buildPack(validPack, output);
  const source = path.join(release, 'manifest.json');
  const linked = path.join(output, 'manifest-linked.json');
  if (!(await hardLinkOrSkip(t, source, linked))) return;
  const result = await verifyRelease(release);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.issues.some((entry) => /hard link|link count/i.test(entry.message)), JSON.stringify(result.issues));
  }
});

test('release verifier enforces its per-file byte limit before JSON parsing', async (t) => {
  const output = await temporary(t, 'canon-pack-release-limit-');
  const release = await buildPack(validPack, output);
  await writeFile(
    path.join(release, 'manifest.json'),
    Buffer.alloc(CONTRACT_LIMITS.release.perFileBytes + 1, 0x20),
  );
  const result = await verifyRelease(release);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(result.issues.some((entry) => entry.code === 'release.limit'), JSON.stringify(result.issues));
    assert.equal(result.issues.some((entry) => entry.code === 'release.invalid-json'), false);
  }
});

test('release verifier enforces file-count and total-byte budgets before parsing', async (t) => {
  const countOutput = await temporary(t, 'canon-pack-release-count-');
  const countRelease = await buildPack(validPack, countOutput);
  for (let index = 0; index < CONTRACT_LIMITS.release.fileCount; index += 1) {
    await writeFile(path.join(countRelease, `extra-${index.toString().padStart(3, '0')}.json`), '{}\n');
  }
  const countResult = await verifyRelease(countRelease);
  assert.equal(countResult.ok, false);
  if (!countResult.ok) {
    assert.ok(countResult.issues.some((entry) => entry.code === 'release.limit'));
  }

  const totalOutput = await temporary(t, 'canon-pack-release-total-');
  const totalRelease = await buildPack(validPack, totalOutput);
  const chunk = Buffer.alloc(CONTRACT_LIMITS.release.perFileBytes, 0x20);
  const filesNeeded = Math.floor(CONTRACT_LIMITS.release.totalBytes / chunk.length) + 1;
  for (let index = 0; index < filesNeeded; index += 1) {
    await writeFile(path.join(totalRelease, `total-${index.toString().padStart(3, '0')}.json`), chunk);
  }
  const totalResult = await verifyRelease(totalRelease);
  assert.equal(totalResult.ok, false);
  if (!totalResult.ok) {
    assert.ok(totalResult.issues.some((entry) => entry.code === 'release.limit'));
  }
});

test('release total-byte failure aborts before opening later data members', async (t) => {
  const output = await temporary(t, 'canon-pack-release-total-abort-');
  const release = await buildPack(validPack, output);
  const chunk = Buffer.alloc(CONTRACT_LIMITS.release.perFileBytes, 0x20);
  const filesNeeded = Math.floor(CONTRACT_LIMITS.release.totalBytes / chunk.length) + 1;
  for (let index = 0; index < filesNeeded; index += 1) {
    await writeFile(path.join(release, `total-${index.toString().padStart(3, '0')}.json`), chunk);
  }

  const protectedMember = path.join(release, 'data/pack.json');
  const hardLinkTarget = path.join(output, 'later-hard-link.json');
  await cp(protectedMember, hardLinkTarget);
  await rm(protectedMember);
  if (!(await hardLinkOrSkip(t, hardLinkTarget, protectedMember))) return;

  const result = await verifyRelease(release);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(
      result.issues.some((entry) => /total-byte limit/i.test(entry.message)),
      JSON.stringify(result.issues),
    );
    assert.equal(
      result.issues.some((entry) => /hard link|link count/i.test(entry.message)),
      false,
      `later data member was opened after total-byte failure: ${JSON.stringify(result.issues)}`,
    );
  }
});

test('release enumeration counts excess unsupported entries at root and in data', async (t) => {
  for (const nested of [false, true]) {
    const output = await temporary(t, 'canon-pack-release-entry-count-');
    const release = await buildPack(validPack, output);
    const directory = nested ? path.join(release, 'data') : release;
    for (let index = 0; index <= CONTRACT_LIMITS.release.fileCount; index += 1) {
      await mkdir(path.join(directory, `unsupported-${index.toString().padStart(3, '0')}`));
    }
    const result = await verifyRelease(release);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.issues.some((entry) => entry.code === 'release.limit'), JSON.stringify(result.issues));
    }
  }
});

test('release verifier rejects malformed UTF-8 before strict JSON parsing', async (t) => {
  const output = await temporary(t, 'canon-pack-release-utf8-');
  const release = await buildPack(validPack, output);
  await writeFile(
    path.join(release, 'manifest.json'),
    Buffer.from([0x7b, 0x22, 0x78, 0x22, 0x3a, 0x22, 0x80, 0x22, 0x7d, 0x0a]),
  );
  const result = await verifyRelease(release);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(
      result.issues.some((entry) => entry.code === 'release.invalid-json' && /utf-?8/i.test(entry.message)),
      JSON.stringify(result.issues),
    );
  }
});

test('release verifier rejects top-level and nested duplicate JSON keys explicitly', async (t) => {
  for (const text of ['{"x":1,"x":2}\n', '{"x":{"y":1,"y":2}}\n']) {
    const output = await temporary(t, 'canon-pack-release-duplicate-');
    const release = await buildPack(validPack, output);
    await writeFile(path.join(release, 'manifest.json'), text);
    const result = await verifyRelease(release);
    assert.equal(result.ok, false);
    if (!result.ok) {
      assert.ok(result.issues.some((entry) => entry.code === 'release.invalid-json' && /duplicate key/i.test(entry.message)), JSON.stringify(result.issues));
    }
  }
});

function graphPack(base: AuthoringPack, nodeCount: number): AuthoringPack {
  const template = base.watchables[0]!;
  const watchables: WatchableRecord[] = Array.from({ length: nodeCount }, (_, index) => ({
    ...template,
    id: `node-${index.toString().padStart(5, '0')}`,
    slug: `node-${index.toString().padStart(5, '0')}`,
  }));
  const relationshipTemplate = base.relationships[0]!;
  const relationships: RelationshipRecord[] = Array.from({ length: Math.max(0, nodeCount - 1) }, (_, index) => ({
    ...relationshipTemplate,
    id: `edge-${index.toString().padStart(5, '0')}`,
    type: 'required',
    prerequisiteId: watchables[index]!.id,
    watchableId: watchables[index + 1]!.id,
  }));
  return { ...base, watchables, relationships };
}

test('relationship traversal is iterative for a long allowed acyclic graph', async () => {
  const pack = await loadPack(validPack);
  const issues = validatePackSemantics(graphPack(pack, CONTRACT_LIMITS.graphNodes - 1));
  assert.equal(issues.some((entry) => entry.code === 'relationship.cycle'), false);
  assert.equal(issues.some((entry) => entry.code.startsWith('relationship.graph-')), false);
});

test('relationship graph node and edge budgets fail closed', async () => {
  const pack = await loadPack(validPack);
  const nodeHeavy = graphPack(pack, CONTRACT_LIMITS.graphNodes + 1);
  assert.ok(validatePackSemantics(nodeHeavy).some((entry) => entry.code === 'relationship.graph-node-limit'));

  const template = pack.relationships[0]!;
  const edgeHeavy: AuthoringPack = {
    ...pack,
    relationships: Array.from({ length: CONTRACT_LIMITS.graphEdges + 1 }, (_, index) => ({
      ...template,
      id: `budget-edge-${index}`,
      type: 'required',
      prerequisiteId: pack.watchables[0]!.id,
      watchableId: pack.watchables[1]!.id,
    })),
  };
  assert.ok(validatePackSemantics(edgeHeavy).some((entry) => entry.code === 'relationship.graph-edge-limit'));
});

test('explicit ordering compares UTF-16 code units and does not call localeCompare', () => {
  const original = String.prototype.localeCompare;
  String.prototype.localeCompare = () => { throw new Error('localeCompare must not be used'); };
  try {
    const values = ['z', 'ä', 'A', '\ud800', '\u{1f600}'];
    assert.deepEqual([...values].sort(compareCodeUnits), [...values].sort());
  } finally {
    String.prototype.localeCompare = original;
  }
});

test('canonical JSON emits array-index-like object keys in UTF-16 code-unit order', () => {
  const original = String.prototype.localeCompare;
  String.prototype.localeCompare = () => { throw new Error('localeCompare must not be used'); };
  try {
    assert.equal(
      canonicalJson({ '2': 'two', '10': 'ten', a: { '2': 2, '10': 10 } }),
      '{\n  "10": "ten",\n  "2": "two",\n  "a": {\n    "10": 10,\n    "2": 2\n  }\n}\n',
    );
  } finally {
    String.prototype.localeCompare = original;
  }
});

test('loadPack orders non-ASCII filenames by UTF-16 code units without localeCompare', async (t) => {
  const pack = await copyPack(t);
  const sources = path.join(pack, 'src/sources');
  await rm(sources, { recursive: true });
  await mkdir(sources);
  await Promise.all([
    writeFile(path.join(sources, '😀.yaml'), 'marker: emoji\n'),
    writeFile(path.join(sources, 'ä.yaml'), 'marker: umlaut\n'),
    writeFile(path.join(sources, 'z.yaml'), 'marker: zed\n'),
  ]);

  const original = String.prototype.localeCompare;
  String.prototype.localeCompare = () => { throw new Error('localeCompare must not be used'); };
  try {
    const loaded = await loadPack(pack);
    assert.deepEqual(
      (loaded.sources as unknown as Array<{ marker: string }>).map((record) => record.marker),
      ['zed', 'umlaut', 'emoji'],
    );
  } finally {
    String.prototype.localeCompare = original;
  }
});

test('production builder payloads order records by UTF-16 code units without localeCompare', async () => {
  const pack = await loadPack(validPack);
  const ids = ['z', 'ä', 'A', '\ud800', '\u{1f600}'];
  const original = String.prototype.localeCompare;
  String.prototype.localeCompare = () => { throw new Error('localeCompare must not be used'); };
  try {
    const payloads = createReleasePayloads({
      ...pack,
      sources: ids.map((id) => ({ ...pack.sources[0]!, id })),
    });
    const sources = payloads.get('data/sources.json') as unknown as Array<{ id: string }>;
    assert.deepEqual(sources.map((source) => source.id), [...ids].sort());
  } finally {
    String.prototype.localeCompare = original;
  }
});

test('production release ordering validation uses UTF-16 code units and rejects wrong order', async () => {
  const ids = ['z', 'ä', 'A', '\ud800', '\u{1f600}'];
  const ordered = [...ids].sort();
  const payloadsWithSources = (sourceIds: string[]) => ({
    manifest: null,
    compatibility: null,
    pack: null,
    sources: sourceIds.map((id) => ({ id })),
    containers: null,
    watchableTypes: null,
    watchables: null,
    memberships: null,
    relationships: null,
  });
  const original = String.prototype.localeCompare;
  String.prototype.localeCompare = () => { throw new Error('localeCompare must not be used'); };
  let acceptedValidation: ReturnType<typeof validateReleasePayloads>;
  let rejectedValidation: ReturnType<typeof validateReleasePayloads>;
  try {
    // Ordering validation runs synchronously before schema validation's first await.
    acceptedValidation = validateReleasePayloads(payloadsWithSources(ordered));
    rejectedValidation = validateReleasePayloads(payloadsWithSources([...ordered].reverse()));
  } finally {
    String.prototype.localeCompare = original;
  }
  const accepted = await acceptedValidation;
  assert.equal(accepted.some((entry) => entry.code === 'release-payload.record-order'), false);
  const rejected = await rejectedValidation;
  assert.equal(rejected.some((entry) => entry.code === 'release-payload.record-order'), true);
});

test('verifyRelease applies UTF-16 code-unit record ordering without localeCompare', async (t) => {
  const output = await temporary(t, 'canon-pack-release-order-');
  const release = await buildPack(validPack, output);
  const sourceTemplate = (
    JSON.parse(await readFile(path.join(release, 'data/sources.json'), 'utf8')) as Array<Record<string, unknown>>
  )[0]!;
  const codeUnitOrder = ['z', 'ä', '😀'];
  const sources = codeUnitOrder.map((id) => ({ ...sourceTemplate, id }));
  await rewriteReleasePayload(release, 'data/sources.json', sources);

  const original = String.prototype.localeCompare;
  String.prototype.localeCompare = () => { throw new Error('localeCompare must not be used'); };
  try {
    const accepted = await verifyRelease(release);
    assert.equal(accepted.ok, false, 'non-UUID fixture IDs should still fail schema validation');
    if (!accepted.ok) {
      assert.equal(
        accepted.issues.some((entry) => entry.code === 'release-payload.record-order'),
        false,
        JSON.stringify(accepted.issues),
      );
    }

    await rewriteReleasePayload(release, 'data/sources.json', [...sources].reverse());
    const rejected = await verifyRelease(release);
    assert.equal(rejected.ok, false);
    if (!rejected.ok) {
      assert.ok(
        rejected.issues.some((entry) => entry.code === 'release-payload.record-order'),
        JSON.stringify(rejected.issues),
      );
    }
  } finally {
    String.prototype.localeCompare = original;
  }
});

test('authoring loader bounds YAML strings and nesting on its production path', async (t) => {
  const stringPack = await copyPack(t);
  await writeFile(
    path.join(stringPack, 'src/sources/yaml-string-limit.yaml'),
    `value: ${'x'.repeat(CONTRACT_LIMITS.stringCodeUnits + 1)}\n`,
  );
  await assert.rejects(loadPack(stringPack), /yaml string.*limit|string.*code unit/i);

  const nestingPack = await copyPack(t);
  const depth = CONTRACT_LIMITS.nestingDepth + 1;
  await writeFile(
    path.join(nestingPack, 'src/sources/yaml-nesting-limit.yaml'),
    `value: ${'['.repeat(depth)}null${']'.repeat(depth)}\n`,
  );
  await assert.rejects(loadPack(nestingPack), /yaml nesting.*limit|nesting depth/i);
});

test('authoring loader bounds YAML members and elements on its production path', async (t) => {
  const pack = await copyPack(t);
  await writeFile(
    path.join(pack, 'src/sources/yaml-element-limit.yaml'),
    `values:\n${'- 0\n'.repeat(CONTRACT_LIMITS.jsonContainerEntries + 1)}`,
  );
  await assert.rejects(loadPack(pack), /yaml (?:member|element|container entry).*limit/i);
});

test('authoring loader enforces an explicit total-record budget', async (t) => {
  const pack = await copyPack(t);
  const collections = [
    'sources',
    'containers',
    'watchable-types',
    'watchables',
    'memberships',
    'relationships',
  ];
  for (const collection of collections) {
    const collectionPath = path.join(pack, 'src', collection);
    await rm(collectionPath, { recursive: true });
    await mkdir(collectionPath);
  }
  const directory = path.join(pack, 'src/sources');
  for (let index = 0; index <= CONTRACT_LIMITS.authoring.totalRecords; index += 1) {
    await writeFile(path.join(directory, `record-${index.toString().padStart(4, '0')}.yaml`), 'null\n');
  }
  await assert.rejects(loadPack(pack), /authoring total-record limit/i);
});

test('release verifier enforces the aggregate JSON member/element limit across individually bounded containers', async (t) => {
  const output = await temporary(t, 'canon-pack-release-json-entry-limit-');
  const release = await buildPack(validPack, output);
  const containerCount = 11;
  const entriesPerContainer = Math.floor(CONTRACT_LIMITS.jsonMemberElementCount / containerCount) + 1;
  assert.ok(entriesPerContainer <= CONTRACT_LIMITS.jsonContainerEntries);
  await writeFile(
    path.join(release, 'manifest.json'),
    `${JSON.stringify(
      Array.from(
        { length: containerCount },
        () => Array.from({ length: entriesPerContainer }, () => 0),
      ),
    )}\n`,
  );
  const result = await verifyRelease(release);
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.ok(
      result.issues.some(
        (entry) =>
          entry.code === 'release.invalid-json' &&
          /member.*element.*limit|aggregate.*limit/i.test(entry.message),
      ),
      JSON.stringify(result.issues),
    );
  }
});

test('relationship graph budgets include recommended and optional-connection edges', async () => {
  const pack = await loadPack(validPack);
  const template = pack.relationships[0]!;
  const optionalEdgeHeavy: AuthoringPack = {
    ...pack,
    relationships: Array.from({ length: CONTRACT_LIMITS.graphEdges + 1 }, (_, index) => ({
      ...template,
      id: `optional-budget-edge-${index}`,
      type: 'optional-connection',
      prerequisiteId: pack.watchables[0]!.id,
      watchableId: pack.watchables[1]!.id,
    })),
  };
  assert.ok(
    validatePackSemantics(optionalEdgeHeavy).some(
      (entry) => entry.code === 'relationship.graph-edge-limit',
    ),
  );

  const recommendedNodeHeavy: AuthoringPack = {
    ...pack,
    relationships: Array.from(
      { length: Math.floor(CONTRACT_LIMITS.graphNodes / 2) + 1 },
      (_, index) => ({
        ...template,
        id: `recommended-budget-edge-${index}`,
        type: 'recommended',
        prerequisiteId: `recommended-node-${index * 2}`,
        watchableId: `recommended-node-${index * 2 + 1}`,
      }),
    ),
  };
  assert.ok(
    validatePackSemantics(recommendedNodeHeavy).some(
      (entry) => entry.code === 'relationship.graph-node-limit',
    ),
  );
});

test('optional and recommended cycles do not acquire dependency-cycle semantics', async () => {
  const pack = await loadPack(validPack);
  const template = pack.relationships[0]!;
  const relationships: RelationshipRecord[] = [
    { ...template, id: 'optional-cycle-a', type: 'optional-connection', prerequisiteId: pack.watchables[0]!.id, watchableId: pack.watchables[1]!.id },
    { ...template, id: 'recommended-cycle-b', type: 'recommended', prerequisiteId: pack.watchables[1]!.id, watchableId: pack.watchables[0]!.id },
  ];
  assert.equal(
    validatePackSemantics({ ...pack, relationships }).some((entry) => entry.code === 'relationship.cycle'),
    false,
  );
});

test('production paths reject FIFOs and Unix sockets without opening special files', async (t) => {
  const fifoPack = await copyPack(t);
  const fifo = path.join(fifoPack, 'src/sources/blocked.yaml');
  try {
    await execFileAsync('mkfifo', [fifo], { timeout: 2_000 });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'EPERM' || code === 'EACCES' || code === 'ENOSYS') {
      t.skip(`FIFO creation unavailable: ${code}`);
      return;
    }
    throw error;
  }
  await assert.rejects(loadPack(fifoPack), /unsupported authoring entry|regular file/i);

  const output = await temporary(t, 'canon-pack-release-socket-');
  const release = await buildPack(validPack, output);
  const socketPath = path.join(release, 'blocked.socket');
  const server = createServer();
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(socketPath, resolve);
  });
  const result = await verifyRelease(release);
  assert.equal(result.ok, false);
  if (!result.ok) assert.ok(result.issues.some((entry) => entry.code === 'release.unsafe-entry'));
});
