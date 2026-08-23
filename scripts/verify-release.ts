import path from 'node:path';

import { verifyRelease } from '../tooling/release-verifier.js';

const releaseRoot = process.argv[2];
if (!releaseRoot) {
  console.error('Usage: npm run verify-release -- <release-directory>');
  process.exitCode = 2;
} else {
  const result = await verifyRelease(path.resolve(releaseRoot));
  if (result.ok) {
    console.log(`PASS: ${path.resolve(releaseRoot)}`);
  } else {
    for (const issue of result.issues) {
      console.error(`${issue.code} ${issue.path}: ${issue.message}`);
    }
    process.exitCode = 1;
  }
}
