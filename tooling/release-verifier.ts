import { createHash } from 'node:crypto';
import { readdir } from 'node:fs/promises';

import { canonicalJson } from './canonical-json.js';
import { validateReleasePayloads } from './release-payload.js';
import { validateReleaseControls } from './release-schema.js';
import {
  openAnchoredDirectory,
  openChildDirectory,
  readRegularFile,
  type AnchoredDirectory,
} from './secure-filesystem.js';
import type { ValidationIssue } from './types.js';

interface InventoryEntry {
  path: string;
  mediaType: string;
  bytes: number;
}

interface ChecksumEntry {
  path: string;
  sha256: string;
}

const ROOT_FILES = [
  'checksums.json',
  'compatibility.json',
  'inventory.json',
  'manifest.json',
] as const;
const DATA_FILES = [
  'containers.json',
  'memberships.json',
  'pack.json',
  'relationships.json',
  'sources.json',
  'watchable-types.json',
  'watchables.json',
] as const;
const INVENTORIED_FILES = [
  'compatibility.json',
  ...DATA_FILES.map((name) => `data/${name}`),
  'manifest.json',
].sort();
const CHECKSUMMED_FILES = [...INVENTORIED_FILES, 'inventory.json'].sort();
const RELEASE_FILES = [...CHECKSUMMED_FILES, 'checksums.json'].sort();

export type ReleaseVerificationResult =
  | {
      ok: true;
      manifest: Record<string, unknown>;
      files: ReadonlyMap<string, Buffer>;
    }
  | { ok: false; issues: ValidationIssue[] };

function issue(code: string, pathValue: string, message: string): ValidationIssue {
  return { code, path: pathValue, message };
}

function isSafePath(value: string): boolean {
  return RELEASE_FILES.includes(value);
}

function parseCanonicalJson(
  relativePath: string,
  bytes: Buffer,
  issues: ValidationIssue[],
): unknown {
  const text = bytes.toString('utf8');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    issues.push(issue('release.invalid-json', `/${relativePath}`, (error as Error).message));
    return undefined;
  }
  try {
    if (canonicalJson(value) !== text) {
      issues.push(
        issue('release.non-canonical-json', `/${relativePath}`, 'JSON bytes are not canonical'),
      );
    }
  } catch (error) {
    issues.push(issue('release.invalid-json', `/${relativePath}`, (error as Error).message));
  }
  return value;
}

async function readReleaseFile(
  root: AnchoredDirectory,
  data: AnchoredDirectory | undefined,
  relativePath: string,
): Promise<Buffer> {
  if (relativePath.startsWith('data/')) {
    if (!data) throw new Error('data directory is unavailable');
    return readRegularFile(data, relativePath.slice('data/'.length));
  }
  return readRegularFile(root, relativePath);
}

async function scanRelease(
  root: AnchoredDirectory,
  data: AnchoredDirectory | undefined,
): Promise<{ files: string[]; issues: ValidationIssue[] }> {
  const files: string[] = [];
  const issues: ValidationIssue[] = [];
  for (const entry of await readdir(root.path, { withFileTypes: true })) {
    if (entry.name === 'data') {
      if (!entry.isDirectory() || entry.isSymbolicLink()) {
        issues.push(issue('release.unsafe-entry', '/data', 'data must be a regular directory'));
      }
    } else if (entry.isFile() && !entry.isSymbolicLink()) {
      files.push(entry.name);
      if (!(ROOT_FILES as readonly string[]).includes(entry.name)) {
        issues.push(
          issue('release.unlisted-file', `/${entry.name}`, 'File is not permitted by contract 0.2'),
        );
      }
    } else {
      issues.push(
        issue('release.unsafe-entry', `/${entry.name}`, 'Only regular contract files are permitted'),
      );
    }
  }
  if (data) {
    for (const entry of await readdir(data.path, { withFileTypes: true })) {
      const relativePath = `data/${entry.name}`;
      if (entry.isFile() && !entry.isSymbolicLink()) {
        files.push(relativePath);
        if (!(DATA_FILES as readonly string[]).includes(entry.name)) {
          issues.push(
            issue('release.unlisted-file', `/${relativePath}`, 'File is not permitted by contract 0.2'),
          );
        }
      } else {
        issues.push(
          issue('release.unsafe-entry', `/${relativePath}`, 'Only regular data files are permitted'),
        );
      }
    }
  }
  return { files: files.sort(), issues };
}

function validInventory(value: unknown): value is { files: InventoryEntry[] } {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { files?: unknown }).files)) {
    return false;
  }
  return (value as { files: unknown[] }).files.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const record = entry as Record<string, unknown>;
    return (
      Object.keys(record).sort().join(',') === 'bytes,mediaType,path' &&
      typeof record.path === 'string' &&
      isSafePath(record.path) &&
      record.mediaType === 'application/json' &&
      Number.isSafeInteger(record.bytes) &&
      Number(record.bytes) >= 0
    );
  });
}

function validChecksums(value: unknown): value is { algorithm: 'sha256'; files: ChecksumEntry[] } {
  if (!value || typeof value !== 'object') return false;
  const record = value as Record<string, unknown>;
  if (record.algorithm !== 'sha256' || !Array.isArray(record.files)) return false;
  return record.files.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const checksum = entry as Record<string, unknown>;
    return (
      Object.keys(checksum).sort().join(',') === 'path,sha256' &&
      typeof checksum.path === 'string' &&
      isSafePath(checksum.path) &&
      typeof checksum.sha256 === 'string' &&
      /^[0-9a-f]{64}$/.test(checksum.sha256)
    );
  });
}

export async function verifyRelease(
  releaseRootInput: string,
): Promise<ReleaseVerificationResult> {
  const issues: ValidationIssue[] = [];
  let releaseRoot: AnchoredDirectory;
  try {
    releaseRoot = await openAnchoredDirectory(releaseRootInput);
  } catch (error) {
    return { ok: false, issues: [issue('release.unreadable', '/', (error as Error).message)] };
  }

  let dataDirectory: AnchoredDirectory | undefined;
  try {
    try {
      dataDirectory = await openChildDirectory(releaseRoot, 'data');
    } catch (error) {
      issues.push(issue('release.missing-file', '/data', (error as Error).message));
    }

    const scan = await scanRelease(releaseRoot, dataDirectory);
    issues.push(...scan.issues);
    const fileBytes = new Map<string, Buffer>();
    const parsedFiles = new Map<string, unknown>();
    for (const relativePath of RELEASE_FILES) {
      try {
        const bytes = await readReleaseFile(releaseRoot, dataDirectory, relativePath);
        fileBytes.set(relativePath, bytes);
        parsedFiles.set(relativePath, parseCanonicalJson(relativePath, bytes, issues));
      } catch (error) {
        issues.push(issue('release.missing-file', `/${relativePath}`, (error as Error).message));
      }
    }
    const manifestValue = parsedFiles.get('manifest.json');
    const compatibilityValue = parsedFiles.get('compatibility.json');
    const inventoryValue = parsedFiles.get('inventory.json');
    const checksumsValue = parsedFiles.get('checksums.json');

    issues.push(
      ...(await validateReleaseControls({
        manifest: manifestValue,
        compatibility: compatibilityValue,
        inventory: inventoryValue,
        checksums: checksumsValue,
      })),
    );

    if (!validInventory(inventoryValue)) {
      issues.push(issue('inventory.invalid', '/inventory.json', 'Inventory has an invalid shape'));
    }
    if (!validChecksums(checksumsValue)) {
      issues.push(issue('checksums.invalid', '/checksums.json', 'Checksums have an invalid shape'));
    }
    if (!validInventory(inventoryValue) || !validChecksums(checksumsValue)) {
      return { ok: false, issues };
    }

    const inventoryPaths = inventoryValue.files.map((entry) => entry.path);
    const checksumPaths = checksumsValue.files.map((entry) => entry.path);
    if (new Set(inventoryPaths).size !== inventoryPaths.length) {
      issues.push(issue('inventory.duplicate-path', '/inventory.json', 'Inventory paths must be unique'));
    }
    if (new Set(checksumPaths).size !== checksumPaths.length) {
      issues.push(issue('checksums.duplicate-path', '/checksums.json', 'Checksum paths must be unique'));
    }
    if (JSON.stringify(inventoryPaths) !== JSON.stringify(INVENTORIED_FILES)) {
      issues.push(
        issue('inventory.file-set', '/inventory.json', 'Inventory must exactly match contract 0.2'),
      );
    }
    if (JSON.stringify(checksumPaths) !== JSON.stringify(CHECKSUMMED_FILES)) {
      issues.push(
        issue('checksums.file-set', '/checksums.json', 'Checksums must exactly match contract 0.2'),
      );
    }

    const actualSet = new Set(scan.files);
    const expectedSet = new Set<string>(RELEASE_FILES);
    for (const actual of scan.files) {
      if (!expectedSet.has(actual)) {
        issues.push(
          issue('release.unlisted-file', `/${actual}`, 'File is not permitted by contract 0.2'),
        );
      }
    }
    for (const expected of RELEASE_FILES) {
      if (!actualSet.has(expected)) {
        issues.push(issue('release.missing-file', `/${expected}`, 'Required file is missing'));
      }
    }

    const inventoryByPath = new Map(inventoryValue.files.map((entry) => [entry.path, entry]));
    const checksumsByPath = new Map(checksumsValue.files.map((entry) => [entry.path, entry]));
    for (const relativePath of CHECKSUMMED_FILES) {
      const checksum = checksumsByPath.get(relativePath);
      const bytes = fileBytes.get(relativePath);
      if (!checksum || !bytes) continue;
      const actualDigest = createHash('sha256').update(bytes).digest('hex');
      if (actualDigest !== checksum.sha256) {
        issues.push(issue('checksum.mismatch', `/${relativePath}`, 'SHA-256 digest does not match'));
      }
      const inventoryEntry = inventoryByPath.get(relativePath);
      if (inventoryEntry && bytes.length !== inventoryEntry.bytes) {
        issues.push(issue('inventory.byte-size', `/${relativePath}`, 'Byte size does not match'));
      }
    }

    issues.push(
      ...(await validateReleasePayloads({
        manifest: manifestValue,
        compatibility: compatibilityValue,
        pack: parsedFiles.get('data/pack.json'),
        sources: parsedFiles.get('data/sources.json'),
        containers: parsedFiles.get('data/containers.json'),
        watchableTypes: parsedFiles.get('data/watchable-types.json'),
        watchables: parsedFiles.get('data/watchables.json'),
        memberships: parsedFiles.get('data/memberships.json'),
        relationships: parsedFiles.get('data/relationships.json'),
      })),
    );

    return issues.length > 0
      ? { ok: false, issues }
      : {
          ok: true,
          manifest: manifestValue as Record<string, unknown>,
          files: new Map(
            [...fileBytes.entries()].map(([relativePath, bytes]) => [relativePath, Buffer.from(bytes)]),
          ),
        };
  } finally {
    if (dataDirectory) await dataDirectory.handle.close();
    await releaseRoot.handle.close();
  }
}
