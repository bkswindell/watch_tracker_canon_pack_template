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
): Promise<Buffer> {
  const segments = validateRelativePath(relativePath);
  const handle = await open(
    path.join(directory.path, ...segments),
    constants.O_RDONLY | constants.O_NOFOLLOW,
  );
  try {
    const fileStat = await handle.stat();
    if (!fileStat.isFile()) {
      throw new Error(`Expected a regular file: ${relativePath}`);
    }
    return await handle.readFile();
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
