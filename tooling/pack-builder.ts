import { createHash } from 'node:crypto';
import { lstat, mkdir, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';

import { canonicalJson, type JsonValue } from './canonical-json.js';
import { compareCodeUnits } from './deterministic-order.js';
import { validatePack } from './pack-validator.js';
import {
  openAnchoredDirectory,
  openChildDirectory,
  writeRegularFile,
  type AnchoredDirectory,
} from './secure-filesystem.js';
import type { AuthoringPack } from './types.js';

const MEDIA_TYPE = 'application/json';

function sha256(content: string): string {
  return createHash('sha256').update(content, 'utf8').digest('hex');
}

function canonicalUrn(packId: string, entityId: string): string {
  return `urn:watch-tracker:canon-pack:${packId}:entity:${entityId}`;
}

function sortedById<T extends { id: string }>(records: T[]): T[] {
  return [...records].sort((left, right) => compareCodeUnits(left.id, right.id));
}

/** Create the payload map used by the production builder. Exported for deterministic-order tests. */
export function createReleasePayloads(pack: AuthoringPack): Map<string, JsonValue> {
  const entity = <T extends { id: string }>(record: T) => ({
    ...record,
    canonicalUrn: canonicalUrn(pack.pack.id, record.id),
  });

  return new Map<string, JsonValue>([
    ['manifest.json', {
      checksumAlgorithm: 'sha256',
      contractVersion: '0.2.0',
      controlFiles: {
        checksums: 'checksums.json',
        compatibility: 'compatibility.json',
        inventory: 'inventory.json',
      },
      packId: pack.pack.id,
      packSlug: pack.pack.slug,
      packTitle: pack.pack.title,
      packVersion: pack.pack.version,
    }],
    ['compatibility.json', {
      authoringContract: pack.contractVersion,
      coreSchema: pack.pack.compatibility.coreSchema,
      releaseContract: '0.2.0',
    }],
    ['data/pack.json', pack.pack as unknown as JsonValue],
    ['data/sources.json', sortedById(pack.sources) as unknown as JsonValue],
    ['data/containers.json', sortedById(pack.containers).map(entity) as unknown as JsonValue],
    ['data/watchable-types.json', sortedById(pack.watchableTypes).map(entity) as unknown as JsonValue],
    ['data/watchables.json', sortedById(pack.watchables).map(entity) as unknown as JsonValue],
    ['data/memberships.json', sortedById(pack.memberships) as unknown as JsonValue],
    ['data/relationships.json', sortedById(pack.relationships) as unknown as JsonValue],
  ]);
}

async function closeDirectory(directory: AnchoredDirectory | undefined): Promise<void> {
  if (directory) await directory.handle.close();
}

function sameIdentity(
  left: Awaited<ReturnType<AnchoredDirectory['handle']['stat']>>,
  right: Awaited<ReturnType<AnchoredDirectory['handle']['stat']>>,
): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

export async function buildPack(packRoot: string, outputRootInput: string): Promise<string> {
  const validation = await validatePack(packRoot);
  if (!validation.ok) {
    throw new Error(`Canon Pack validation failed: ${JSON.stringify(validation.issues)}`);
  }

  const outputRoot = await openAnchoredDirectory(outputRootInput);
  const outputIdentity = await outputRoot.handle.stat();
  const artifactName = `${validation.pack.pack.slug}-${validation.pack.pack.version}`;
  const anchoredArtifactPath = path.join(outputRoot.path, artifactName);
  let artifact: AnchoredDirectory | undefined;
  let dataDirectory: AnchoredDirectory | undefined;

  try {
    try {
      await mkdir(anchoredArtifactPath, { mode: 0o755 });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new Error(`Release artifact already exists: ${path.resolve(outputRootInput, artifactName)}`);
      }
      throw error;
    }
    artifact = await openChildDirectory(outputRoot, artifactName);
    const artifactIdentity = await artifact.handle.stat();
    const reservedArtifact = await lstat(anchoredArtifactPath);
    if (reservedArtifact.isSymbolicLink() || !sameIdentity(artifactIdentity, reservedArtifact)) {
      throw new Error('Release artifact destination identity changed before construction');
    }
    if ((await readdir(artifact.path)).length !== 0) {
      throw new Error('Release artifact destination was not empty after reservation');
    }
    await mkdir(path.join(artifact.path, 'data'), { mode: 0o755 });
    dataDirectory = await openChildDirectory(artifact, 'data');

    const payloads = createReleasePayloads(validation.pack);
    const rendered = new Map<string, string>();
    for (const [relativePath, value] of payloads) {
      rendered.set(relativePath, canonicalJson(value));
    }

    const inventory = {
      files: [...rendered.entries()]
        .map(([relativePath, content]) => ({
          bytes: Buffer.byteLength(content, 'utf8'),
          mediaType: MEDIA_TYPE,
          path: relativePath,
        }))
        .sort((left, right) => compareCodeUnits(left.path, right.path)),
    };
    rendered.set('inventory.json', canonicalJson(inventory));

    const checksums = {
      algorithm: 'sha256',
      files: [...rendered.entries()]
        .map(([relativePath, content]) => ({
          path: relativePath,
          sha256: sha256(content),
        }))
        .sort((left, right) => compareCodeUnits(left.path, right.path)),
    };
    rendered.set('checksums.json', canonicalJson(checksums));

    for (const [relativePath, content] of rendered) {
      if (relativePath.startsWith('data/')) {
        await writeRegularFile(dataDirectory, relativePath.slice('data/'.length), content);
      } else {
        await writeRegularFile(artifact, relativePath, content);
      }
    }
    await dataDirectory.handle.sync();
    await artifact.handle.sync();

    let currentOutput: AnchoredDirectory;
    try {
      currentOutput = await openAnchoredDirectory(outputRootInput);
    } catch (error) {
      throw new Error('Output directory identity changed during build', { cause: error });
    }
    try {
      if (!sameIdentity(outputIdentity, await currentOutput.handle.stat())) {
        throw new Error('Output directory identity changed during build');
      }
    } finally {
      await currentOutput.handle.close();
    }
    const currentArtifact = await lstat(anchoredArtifactPath);
    if (currentArtifact.isSymbolicLink() || !sameIdentity(artifactIdentity, currentArtifact)) {
      throw new Error('Release artifact destination identity changed during build');
    }
    const outputRealPath = await realpath(outputRoot.path);
    const artifactRealPath = await realpath(artifact.path);
    if (artifactRealPath !== path.join(outputRealPath, artifactName)) {
      throw new Error('Release artifact destination moved during build');
    }

    return artifactRealPath;
  } finally {
    await closeDirectory(dataDirectory);
    await closeDirectory(artifact);
    await outputRoot.handle.close();
  }
}
