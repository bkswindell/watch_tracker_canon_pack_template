import { mkdir } from 'node:fs/promises';
import path from 'node:path';

import { buildPack } from '../tooling/pack-builder.js';

const packRoot = path.resolve(process.argv[2] ?? '.');
const outputRoot = path.resolve(process.argv[3] ?? 'dist');
await mkdir(outputRoot, { recursive: true });
const artifactPath = await buildPack(packRoot, outputRoot);
console.log(artifactPath);
