import path from 'node:path';

import { validatePack } from '../tooling/pack-validator.js';

const packRoot = path.resolve(process.argv[2] ?? '.');
const result = await validatePack(packRoot);
if (result.ok) {
  console.log(`PASS: ${result.pack.pack.slug}@${result.pack.pack.version}`);
} else {
  for (const issue of result.issues) {
    console.error(`${issue.code} ${issue.path}: ${issue.message}`);
  }
  process.exitCode = 1;
}
