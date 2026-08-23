import { compareCodeUnits } from './deterministic-order.js';

export type JsonPrimitive = null | boolean | number | string;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

function normalize(value: unknown, path: string): JsonValue {
  if (value === null) {
    return null;
  }

  if (typeof value === 'string' || typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new TypeError(`${path} is not valid JSON: numbers must be finite`);
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item, index) => normalize(item, `${path}[${index}]`));
  }

  if (typeof value === 'object') {
    const prototype = Object.getPrototypeOf(value);
    if (prototype !== Object.prototype && prototype !== null) {
      throw new TypeError(`${path} is not valid JSON: objects must be plain records`);
    }

    const result: { [key: string]: JsonValue } = Object.create(null) as {
      [key: string]: JsonValue;
    };
    for (const key of Object.keys(value).sort(compareCodeUnits)) {
      result[key] = normalize((value as Record<string, unknown>)[key], `${path}.${key}`);
    }
    return result;
  }

  throw new TypeError(`${path} is not valid JSON: unsupported ${typeof value} value`);
}

function stringifyCanonical(value: JsonValue, depth: number): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);

  const indentation = '  '.repeat(depth);
  const childIndentation = '  '.repeat(depth + 1);
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    return `[\n${value.map((item) => `${childIndentation}${stringifyCanonical(item, depth + 1)}`).join(',\n')}\n${indentation}]`;
  }

  const keys = Object.keys(value).sort(compareCodeUnits);
  if (keys.length === 0) return '{}';
  return `{\n${keys
    .map(
      (key) =>
        `${childIndentation}${JSON.stringify(key)}: ${stringifyCanonical(value[key]!, depth + 1)}`,
    )
    .join(',\n')}\n${indentation}}`;
}

export function canonicalJson(value: unknown): string {
  return `${stringifyCanonical(normalize(value, '$'), 0)}\n`;
}
