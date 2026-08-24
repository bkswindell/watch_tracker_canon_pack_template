import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { buildPack } from '../tooling/pack-builder.js';
import { verifyRelease } from '../tooling/release-verifier.js';

function verifiedFiles(result: Awaited<ReturnType<typeof verifyRelease>>): ReadonlyMap<string, Buffer> {
  if (!result.ok) {
    const details = result.issues
      .map((entry) => `${entry.code} ${entry.path}: ${entry.message}`)
      .join('\n');
    throw new Error(details);
  }
  return result.files;
}

export async function verifyCurrentExample(repositoryRoot: string): Promise<string> {
  const temporaryRoot = await mkdtemp(path.join(os.tmpdir(), 'watch-tracker-pack-'));
  try {
    const generatedArtifact = await buildPack(repositoryRoot, temporaryRoot);
    const artifactName = path.basename(generatedArtifact);
    const committedArtifact = path.join(repositoryRoot, 'examples', artifactName);
    const expected = verifiedFiles(await verifyRelease(committedArtifact));
    const actual = verifiedFiles(await verifyRelease(generatedArtifact));
    const paths = [...new Set([...expected.keys(), ...actual.keys()])].sort();

    for (const relativePath of paths) {
      const expectedBytes = expected.get(relativePath);
      const actualBytes = actual.get(relativePath);
      if (!expectedBytes || !actualBytes || !expectedBytes.equals(actualBytes)) {
        throw new Error(`Committed example differs from source-built artifact at ${relativePath}`);
      }
    }
    return artifactName;
  } finally {
    await rm(temporaryRoot, { force: true, recursive: true });
  }
}

const repositoryRoot = path.resolve(process.argv[2] ?? '.');
try {
  const artifactName = await verifyCurrentExample(repositoryRoot);
  console.log(`PASS current example: ${artifactName}`);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
