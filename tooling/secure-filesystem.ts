import { constants } from 'node:fs';
import {
  open,
  stat as statPath,
  type FileHandle,
} from 'node:fs/promises';
import path from 'node:path';

export interface AnchoredDirectory {
  handle: FileHandle;
  path: string;
}

function sameFile(
  left: Awaited<ReturnType<FileHandle['stat']>>,
  right: Awaited<ReturnType<typeof statPath>>,
): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

function sameSnapshot(
  left: Awaited<ReturnType<FileHandle['stat']>>,
  right: Awaited<ReturnType<FileHandle['stat']>>,
): boolean {
  return (
    sameFile(left, right) &&
    left.mode === right.mode &&
    left.nlink === right.nlink &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.ctimeMs === right.ctimeMs
  );
}

function validateRegularFile(
  fileStat: Awaited<ReturnType<FileHandle['stat']>>,
  relativePath: string,
  maximumBytes: number,
  remainingTotalBytes: number,
): void {
  if (!fileStat.isFile()) throw new Error(`Expected a regular file: ${relativePath}`);
  if (fileStat.nlink !== 1) {
    throw new Error(`Regular file must have link count 1 (hard links are forbidden): ${relativePath}`);
  }
  if (fileStat.size > remainingTotalBytes) {
    throw new Error(
      `File exceeds remaining total-byte limit (${remainingTotalBytes}): ${relativePath}`,
    );
  }
  if (fileStat.size > maximumBytes) {
    throw new Error(`File exceeds per-file byte limit (${maximumBytes}): ${relativePath}`);
  }
}

function validateRelativePath(relativePath: string): string[] {
  if (
    relativePath.length === 0 ||
    path.posix.isAbsolute(relativePath) ||
    path.posix.normalize(relativePath) !== relativePath ||
    relativePath.startsWith('../') ||
    relativePath.includes('\\')
  ) {
    throw new Error(`Unsafe relative path: ${relativePath}`);
  }
  return relativePath.split('/');
}

export async function openAnchoredDirectory(inputPath: string): Promise<AnchoredDirectory> {
  const flags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW;
  const handle = await open(inputPath, flags);
  try {
    const descriptorStat = await handle.stat();
    if (!descriptorStat.isDirectory()) {
      throw new Error(`Expected a regular directory: ${inputPath}`);
    }
    for (const prefix of ['/proc/self/fd', '/dev/fd']) {
      const candidate = `${prefix}/${handle.fd}`;
      try {
        const candidateStat = await statPath(candidate);
        if (sameFile(descriptorStat, candidateStat)) {
          return { handle, path: candidate };
        }
      } catch {
        // Try the next descriptor filesystem.
      }
    }
    throw new Error('Descriptor-anchored filesystem access is unavailable');
  } catch (error) {
    await handle.close();
    throw error;
  }
}

export async function openChildDirectory(
  parent: AnchoredDirectory,
  name: string,
): Promise<AnchoredDirectory> {
  const [safeName] = validateRelativePath(name);
  if (safeName !== name) throw new Error(`Child directory name must be one segment: ${name}`);
  return openAnchoredDirectory(path.join(parent.path, safeName));
}

export async function readRegularFile(
  directory: AnchoredDirectory,
  relativePath: string,
  maximumBytes = Number.MAX_SAFE_INTEGER,
  remainingTotalBytes = Number.MAX_SAFE_INTEGER,
): Promise<Buffer> {
  const segments = validateRelativePath(relativePath);
  const handle = await open(
    path.join(directory.path, ...segments),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  );
  try {
    if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 0) {
      throw new Error(`Invalid per-file byte limit: ${maximumBytes}`);
    }
    if (!Number.isSafeInteger(remainingTotalBytes) || remainingTotalBytes < 0) {
      throw new Error(`Invalid remaining total-byte limit: ${remainingTotalBytes}`);
    }
    const before = await handle.stat();
    validateRegularFile(before, relativePath, maximumBytes, remainingTotalBytes);

    const chunks: Buffer[] = [];
    let consumed = 0;
    const captureLimit = Math.min(maximumBytes, remainingTotalBytes);
    while (consumed < captureLimit) {
      const bytesToRead = Math.min(64 * 1024, captureLimit - consumed);
      const chunk = Buffer.allocUnsafe(bytesToRead);
      const { bytesRead } = await handle.read(chunk, 0, bytesToRead, null);
      if (bytesRead === 0) break;
      chunks.push(chunk.subarray(0, bytesRead));
      consumed += bytesRead;
    }

    if (consumed === captureLimit) {
      const probe = Buffer.allocUnsafe(1);
      const { bytesRead } = await handle.read(probe, 0, 1, null);
      if (bytesRead > 0) {
        if (remainingTotalBytes < maximumBytes) {
          throw new Error(
            `File exceeds remaining total-byte limit (${remainingTotalBytes}): ${relativePath}`,
          );
        }
        throw new Error(`File exceeds per-file byte limit (${maximumBytes}): ${relativePath}`);
      }
    }

    const after = await handle.stat();
    validateRegularFile(after, relativePath, maximumBytes, remainingTotalBytes);
    if (before.size !== after.size || after.size !== consumed) {
      throw new Error(`Regular file size changed while being read: ${relativePath}`);
    }
    if (!sameSnapshot(before, after)) {
      throw new Error(`Regular file metadata changed while being read: ${relativePath}`);
    }
    return Buffer.concat(chunks, consumed);
  } finally {
    await handle.close();
  }
}


export async function writeRegularFile(
  directory: AnchoredDirectory,
  relativePath: string,
  content: string,
): Promise<void> {
  const segments = validateRelativePath(relativePath);
  const handle = await open(
    path.join(directory.path, ...segments),
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW,
    0o644,
  );
  try {
    const fileStat = await handle.stat();
    if (!fileStat.isFile()) {
      throw new Error(`Expected a regular output file: ${relativePath}`);
    }
    await handle.writeFile(content, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
}
