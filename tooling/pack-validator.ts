import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import type { ErrorObject, ValidateFunction } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';
import type { FormatsPlugin } from 'ajv-formats';

const require = createRequire(import.meta.url);
const addFormats = require('ajv-formats') as FormatsPlugin;

import { loadPack } from './pack-loader.js';
import { validatePackSemantics } from './pack-semantics.js';
import type { AuthoringPack, ValidationIssue, ValidationResult } from './types.js';

const schemaPath = fileURLToPath(new URL('../schemas/authoring/canon-pack.schema.json', import.meta.url));
let schemaValidator: ValidateFunction<AuthoringPack> | undefined;

async function getSchemaValidator(): Promise<ValidateFunction<AuthoringPack>> {
  if (schemaValidator) return schemaValidator;
  const schema = JSON.parse(await readFile(schemaPath, 'utf8')) as object;
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  addFormats(ajv);
  const compiled = ajv.compile<AuthoringPack>(schema);
  schemaValidator = compiled;
  return compiled;
}

function schemaIssues(errors: ErrorObject[]): ValidationIssue[] {
  return errors.map((error) => ({
    code: `schema.${error.keyword}`,
    path: error.instancePath || '/',
    message: error.message ?? 'Schema validation failed',
  }));
}

export async function validatePackDocument(pack: unknown): Promise<ValidationResult> {
  const validateSchema = await getSchemaValidator();
  if (!validateSchema(pack)) {
    return { ok: false, issues: schemaIssues(validateSchema.errors ?? []) };
  }

  const semanticIssues = validatePackSemantics(pack);
  if (semanticIssues.length > 0) {
    return { ok: false, issues: semanticIssues };
  }

  return { ok: true, pack };
}

export async function validatePack(packRoot: string): Promise<ValidationResult> {
  let pack: AuthoringPack;
  try {
    pack = await loadPack(packRoot);
  } catch (error) {
    return {
      ok: false,
      issues: [{ code: 'authoring.load', path: '/', message: (error as Error).message }],
    };
  }

  return validatePackDocument(pack);
}
