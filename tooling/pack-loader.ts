import { readdir } from 'node:fs/promises';

import { parse } from 'yaml';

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

function parseYaml(bytes: Buffer, relativePath: string): unknown {
  try {
    return parse(bytes.toString('utf8'), { uniqueKeys: true });
  } catch (error) {
    throw new Error(`Invalid YAML in ${relativePath}: ${(error as Error).message}`);
  }
}

async function loadCollection(
  sourceRoot: AnchoredDirectory,
  name: CollectionName,
): Promise<unknown[]> {
  const directory = await openChildDirectory(sourceRoot, name);
  try {
    const entries = await readdir(directory.path, { withFileTypes: true });
    const records: unknown[] = [];
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      if (!entry.isFile() || entry.isSymbolicLink() || !entry.name.endsWith('.yaml')) {
        throw new Error(`Unsupported authoring entry: ${name}/${entry.name}`);
      }
      records.push(
        parseYaml(await readRegularFile(directory, entry.name), `${name}/${entry.name}`),
      );
    }
    return records;
  } finally {
    await directory.handle.close();
  }
}

export async function loadPack(packRootInput: string): Promise<AuthoringPack> {
  const packRoot = await openAnchoredDirectory(packRootInput);
  let sourceRoot: AnchoredDirectory | undefined;
  try {
    const config = parseYaml(
      await readRegularFile(packRoot, 'canon-pack.config.yaml'),
      'canon-pack.config.yaml',
    ) as Record<string, unknown>;
    if (
      config === null ||
      typeof config !== 'object' ||
      Object.keys(config).sort().join(',') !== 'contractVersion,sourceDirectory' ||
      config.contractVersion !== '0.2.0' ||
      config.sourceDirectory !== 'src'
    ) {
      throw new Error(
        'canon-pack.config.yaml must declare only contractVersion 0.2.0 and sourceDirectory src',
      );
    }

    sourceRoot = await openChildDirectory(packRoot, 'src');
    const allowed = new Set(['pack.yaml', ...COLLECTIONS]);
    for (const entry of await readdir(sourceRoot.path, { withFileTypes: true })) {
      if (!allowed.has(entry.name)) {
        throw new Error(`Unsupported authoring entry: ${entry.name}`);
      }
      if (entry.name === 'pack.yaml' && (!entry.isFile() || entry.isSymbolicLink())) {
        throw new Error('pack.yaml must be a regular file');
      }
      if (entry.name !== 'pack.yaml' && (!entry.isDirectory() || entry.isSymbolicLink())) {
        throw new Error(`${entry.name} must be a regular directory`);
      }
    }

    const pack = parseYaml(await readRegularFile(sourceRoot, 'pack.yaml'), 'pack.yaml');
    const collections = await Promise.all(
      COLLECTIONS.map((name) => loadCollection(sourceRoot as AnchoredDirectory, name)),
    );

    return {
      contractVersion: '0.2.0',
      pack,
      sources: collections[0],
      containers: collections[1],
      watchableTypes: collections[2],
      watchables: collections[3],
      memberships: collections[4],
      relationships: collections[5],
    } as AuthoringPack;
  } finally {
    if (sourceRoot) await sourceRoot.handle.close();
    await packRoot.handle.close();
  }
}
