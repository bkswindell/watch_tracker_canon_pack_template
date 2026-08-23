import { createHash } from 'node:crypto';
import { opendir } from 'node:fs/promises';

import { canonicalJson } from './canonical-json.js';
import { CONTRACT_LIMITS } from './contract-limits.js';
import { compareCodeUnits } from './deterministic-order.js';
import { validateReleasePayloads } from './release-payload.js';
import { validateReleaseControls } from './release-schema.js';
import {
  openAnchoredDirectory,
  openChildDirectory,
  readRegularFile,
  type AnchoredDirectory,
} from './secure-filesystem.js';
import { parseStrictJson } from './strict-json.js';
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
].sort(compareCodeUnits);
const CHECKSUMMED_FILES = [...INVENTORIED_FILES, 'inventory.json'].sort(compareCodeUnits);
const RELEASE_FILES = [...CHECKSUMMED_FILES, 'checksums.json'].sort(compareCodeUnits);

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
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch (error) {
    issues.push(
      issue('release.invalid-json', `/${relativePath}`, `Invalid UTF-8: ${(error as Error).message}`),
    );
    return undefined;
  }
  let value: unknown;
  try {
    value = parseStrictJson(text);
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

async function scanRelease(
  root: AnchoredDirectory,
  data: AnchoredDirectory | undefined,
): Promise<{ files: string[]; bytes: Map<string, Buffer>; issues: ValidationIssue[] }> {
  const files: string[] = [];
  const bytes = new Map<string, Buffer>();
  const issues: ValidationIssue[] = [];
  let entryCount = 0;
  let totalBytes = 0;

  const encounter = (): boolean => {
    entryCount += 1;
    if (entryCount <= CONTRACT_LIMITS.release.fileCount) return true;
    issues.push(
      issue(
        'release.limit',
        '/',
        `Release directory-entry limit exceeded (${CONTRACT_LIMITS.release.fileCount})`,
      ),
    );
    return false;
  };
  const capture = async (
    directory: AnchoredDirectory,
    name: string,
    relativePath: string,
  ): Promise<boolean> => {
    const remainingTotalBytes = CONTRACT_LIMITS.release.totalBytes - totalBytes;
    try {
      const captured = await readRegularFile(
        directory,
        name,
        CONTRACT_LIMITS.release.perFileBytes,
        remainingTotalBytes,
      );
      if (captured.length > remainingTotalBytes) {
        issues.push(
          issue(
            'release.limit',
            '/',
            `Release total-byte limit exceeded (${CONTRACT_LIMITS.release.totalBytes})`,
          ),
        );
        return false;
      }
      bytes.set(relativePath, captured);
      totalBytes += captured.length;
      return true;
    } catch (error) {
      const message = (error as Error).message;
      if (/total-byte limit/i.test(message)) {
        issues.push(
          issue(
            'release.limit',
            '/',
            `Release total-byte limit exceeded (${CONTRACT_LIMITS.release.totalBytes})`,
          ),
        );
        return false;
      }
      issues.push(
        issue(
          /byte limit/i.test(message) ? 'release.limit' : 'release.unsafe-entry',
          `/${relativePath}`,
          message,
        ),
      );
      return true;
    }
  };

  const rootEntries = await opendir(root.path);
  for await (const entry of rootEntries) {
    if (!encounter()) return { files: files.sort(compareCodeUnits), bytes, issues };
    if (entry.name === 'data') {
      if (!entry.isDirectory() || entry.isSymbolicLink()) {
        issues.push(issue('release.unsafe-entry', '/data', 'data must be a regular directory'));
      }
    } else if (entry.isFile() && !entry.isSymbolicLink()) {
      files.push(entry.name);
      if (!(await capture(root, entry.name, entry.name))) {
        return { files: files.sort(compareCodeUnits), bytes, issues };
      }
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
    const dataEntries = await opendir(data.path);
    for await (const entry of dataEntries) {
      if (!encounter()) return { files: files.sort(compareCodeUnits), bytes, issues };
      const relativePath = `data/${entry.name}`;
      if (entry.isFile() && !entry.isSymbolicLink()) {
        files.push(relativePath);
        if (!(await capture(data, entry.name, relativePath))) {
          return { files: files.sort(compareCodeUnits), bytes, issues };
        }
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
  return { files: files.sort(compareCodeUnits), bytes, issues };
}

function validInventory(value: unknown): value is { files: InventoryEntry[] } {
  if (!value || typeof value !== 'object' || !Array.isArray((value as { files?: unknown }).files)) {
    return false;
  }
  return (value as { files: unknown[] }).files.every((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const record = entry as Record<string, unknown>;
    return (
      Object.keys(record).sort(compareCodeUnits).join(',') === 'bytes,mediaType,path' &&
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
      Object.keys(checksum).sort(compareCodeUnits).join(',') === 'path,sha256' &&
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
    if (scan.issues.some((entry) => entry.code === 'release.limit')) {
      return { ok: false, issues };
    }
    const fileBytes = scan.bytes;
    const parsedFiles = new Map<string, unknown>();
    for (const relativePath of RELEASE_FILES) {
      const bytes = fileBytes.get(relativePath);
      if (!bytes) {
        issues.push(issue('release.missing-file', `/${relativePath}`, 'Required file was not captured'));
        continue;
      }
      parsedFiles.set(relativePath, parseCanonicalJson(relativePath, bytes, issues));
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
