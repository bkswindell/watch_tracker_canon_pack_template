import { opendir } from 'node:fs/promises';

import { parse } from 'yaml';

import { CONTRACT_LIMITS } from './contract-limits.js';
import { compareCodeUnits } from './deterministic-order.js';
import {
  openAnchoredDirectory,
  openChildDirectory,
  readRegularFile,
  type AnchoredDirectory,
} from './secure-filesystem.js';
import type { AuthoringPack } from './types.js';

const COLLECTIONS = [
  'sources',
  'containers',
  'watchable-types',
  'watchables',
  'memberships',
  'relationships',
] as const;
type CollectionName = (typeof COLLECTIONS)[number];

interface AuthoringSnapshot {
  config: Buffer;
  pack: Buffer;
  collections: Map<CollectionName, Array<{ name: string; bytes: Buffer }>>;
}

async function captureAuthoring(packRoot: AnchoredDirectory): Promise<AuthoringSnapshot> {
  let entryCount = 0;
  let totalRecords = 0;
  let totalBytes = 0;
  let unsupportedEntry: string | undefined;
  const account = async (directory: AnchoredDirectory, relativePath: string): Promise<Buffer> => {
    const remainingTotalBytes = CONTRACT_LIMITS.authoring.totalBytes - totalBytes;
    let bytes: Buffer;
    try {
      bytes = await readRegularFile(
        directory,
        relativePath,
        CONTRACT_LIMITS.authoring.perFileBytes,
        remainingTotalBytes,
      );
    } catch (error) {
      if (/total-byte limit/i.test((error as Error).message)) {
        throw new Error(
          `Authoring total-byte limit exceeded (${CONTRACT_LIMITS.authoring.totalBytes})`,
        );
      }
      throw error;
    }
    totalBytes += bytes.length;
    return bytes;
  };
  const encounter = (): void => {
    entryCount += 1;
    if (entryCount > CONTRACT_LIMITS.authoring.fileCount) {
      throw new Error(`Authoring file-count limit exceeded (${CONTRACT_LIMITS.authoring.fileCount})`);
    }
  };

  const config = await account(packRoot, 'canon-pack.config.yaml');
  const collections = new Map<CollectionName, Array<{ name: string; bytes: Buffer }>>();
  let pack: Buffer | undefined;
  const sourceRoot = await openChildDirectory(packRoot, 'src');
  try {
    const sourceEntries = await opendir(sourceRoot.path);
    for await (const entry of sourceEntries) {
      encounter();
      if (entry.name === 'pack.yaml') {
        if (!entry.isFile() || entry.isSymbolicLink()) {
          unsupportedEntry ??= 'pack.yaml must be a regular file';
        } else {
          pack = await account(sourceRoot, entry.name);
        }
        continue;
      }
      if (!(COLLECTIONS as readonly string[]).includes(entry.name)) {
        unsupportedEntry ??= `Unsupported authoring entry: ${entry.name}`;
        continue;
      }
      if (!entry.isDirectory() || entry.isSymbolicLink()) {
        unsupportedEntry ??= `${entry.name} must be a regular directory`;
        continue;
      }

      const name = entry.name as CollectionName;
      const records: Array<{ name: string; bytes: Buffer }> = [];
      collections.set(name, records);
      const collection = await openChildDirectory(sourceRoot, name);
      try {
        const recordEntries = await opendir(collection.path);
        let collectionEntries = 0;
        for await (const record of recordEntries) {
          collectionEntries += 1;
          if (collectionEntries > CONTRACT_LIMITS.authoring.collectionRecords) {
            throw new Error(`Authoring collection entry limit exceeded: ${name}`);
          }
          if (!record.isFile() || record.isSymbolicLink() || !record.name.endsWith('.yaml')) {
            encounter();
            unsupportedEntry ??= `Unsupported authoring entry: ${name}/${record.name}`;
            continue;
          }
          totalRecords += 1;
          if (totalRecords > CONTRACT_LIMITS.authoring.totalRecords) {
            throw new Error(
              `Authoring total-record limit exceeded (${CONTRACT_LIMITS.authoring.totalRecords})`,
            );
          }
          encounter();
          records.push({ name: record.name, bytes: await account(collection, record.name) });
        }
      } finally {
        await collection.handle.close();
      }
    }
  } finally {
    await sourceRoot.handle.close();
  }

  if (totalRecords > CONTRACT_LIMITS.authoring.totalRecords) {
    throw new Error(
      `Authoring total-record limit exceeded (${CONTRACT_LIMITS.authoring.totalRecords})`,
    );
  }
  if (unsupportedEntry) throw new Error(unsupportedEntry);
  if (!pack) throw new Error('pack.yaml is missing');
  for (const name of COLLECTIONS) {
    if (!collections.has(name)) throw new Error(`Authoring collection is missing: ${name}`);
  }
  return { config, pack, collections };
}

function parseYaml(bytes: Buffer, relativePath: string): unknown {
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const parsed = parse(text, { uniqueKeys: true }) as unknown;
    const stack: Array<{ value: unknown; depth: number }> = [{ value: parsed, depth: 0 }];
    let entries = 0;
    const countEntries = (count: number): void => {
      entries += count;
      if (entries > CONTRACT_LIMITS.jsonMemberElementCount) {
        throw new Error('YAML member and element limit exceeded');
      }
    };

    while (stack.length > 0) {
      const current = stack.pop()!;
      if (typeof current.value === 'string') {
        if (current.value.length > CONTRACT_LIMITS.stringCodeUnits) {
          throw new Error('YAML string code unit limit exceeded');
        }
        continue;
      }
      if (!current.value || typeof current.value !== 'object') continue;
      if (current.depth >= CONTRACT_LIMITS.nestingDepth) {
        throw new Error('YAML nesting depth limit exceeded');
      }
      if (Array.isArray(current.value)) {
        if (current.value.length > CONTRACT_LIMITS.jsonContainerEntries) {
          throw new Error('YAML container entry limit exceeded');
        }
        countEntries(current.value.length);
        for (const value of current.value) stack.push({ value, depth: current.depth + 1 });
        continue;
      }

      const members = Object.entries(current.value as Record<string, unknown>);
      if (members.length > CONTRACT_LIMITS.jsonContainerEntries) {
        throw new Error('YAML member limit exceeded');
      }
      countEntries(members.length);
      for (const [key, value] of members) {
        if (key.length > CONTRACT_LIMITS.stringCodeUnits) {
          throw new Error('YAML string code unit limit exceeded');
        }
        stack.push({ value, depth: current.depth + 1 });
      }
    }
    return parsed;
  } catch (error) {
    throw new Error(`Invalid YAML in ${relativePath}: ${(error as Error).message}`);
  }
}

export async function loadPack(packRootInput: string): Promise<AuthoringPack> {
  const packRoot = await openAnchoredDirectory(packRootInput);
  try {
    const snapshot = await captureAuthoring(packRoot);
    const config = parseYaml(snapshot.config, 'canon-pack.config.yaml') as Record<string, unknown>;
    if (
      config === null ||
      typeof config !== 'object' ||
      Object.keys(config).sort(compareCodeUnits).join(',') !== 'contractVersion,sourceDirectory' ||
      config.contractVersion !== '0.2.0' ||
      config.sourceDirectory !== 'src'
    ) {
      throw new Error(
        'canon-pack.config.yaml must declare only contractVersion 0.2.0 and sourceDirectory src',
      );
    }

    const loadedCollections = COLLECTIONS.map((name) =>
      snapshot.collections
        .get(name)!
        .sort((left, right) => compareCodeUnits(left.name, right.name))
        .map((record) => parseYaml(record.bytes, `${name}/${record.name}`)),
    );
    return {
      contractVersion: '0.2.0',
      pack: parseYaml(snapshot.pack, 'pack.yaml'),
      sources: loadedCollections[0],
      containers: loadedCollections[1],
      watchableTypes: loadedCollections[2],
      watchables: loadedCollections[3],
      memberships: loadedCollections[4],
      relationships: loadedCollections[5],
    } as AuthoringPack;
  } finally {
    await packRoot.handle.close();
  }
}
