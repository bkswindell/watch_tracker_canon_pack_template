import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import type { ErrorObject, ValidateFunction } from 'ajv';
import { Ajv2020 } from 'ajv/dist/2020.js';

import type { ValidationIssue } from './types.js';

export interface ReleaseControls {
  manifest: unknown;
  compatibility: unknown;
  inventory: unknown;
  checksums: unknown;
}

const schemaPath = fileURLToPath(
  new URL('../schemas/release/control-files.schema.json', import.meta.url),
);
let validator: ValidateFunction<ReleaseControls> | undefined;

async function getValidator(): Promise<ValidateFunction<ReleaseControls>> {
  if (validator) return validator;
  const schema = JSON.parse(await readFile(schemaPath, 'utf8')) as object;
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  const compiled = ajv.compile<ReleaseControls>(schema);
  validator = compiled;
  return compiled;
}

function toIssue(error: ErrorObject): ValidationIssue {
  return {
    code: `release-schema.${error.keyword}`,
    path: error.instancePath || '/',
    message: error.message ?? 'Release control schema validation failed',
  };
}

export async function validateReleaseControls(
  controls: ReleaseControls,
): Promise<ValidationIssue[]> {
  const validate = await getValidator();
  return validate(controls) ? [] : (validate.errors ?? []).map(toIssue);
}
