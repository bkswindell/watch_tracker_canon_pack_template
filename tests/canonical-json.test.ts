import assert from 'node:assert/strict';
import { test } from 'node:test';

import { canonicalJson } from '../tooling/canonical-json.js';

test('canonicalJson recursively sorts object keys and ends with one newline', () => {
  const value = {
    zebra: 1,
    alpha: {
      two: 2,
      one: 1,
    },
    array: [{ b: 2, a: 1 }, 'unchanged'],
  };

  assert.equal(
    canonicalJson(value),
    '{\n  "alpha": {\n    "one": 1,\n    "two": 2\n  },\n  "array": [\n    {\n      "a": 1,\n      "b": 2\n    },\n    "unchanged"\n  ],\n  "zebra": 1\n}\n',
  );
});

test('canonicalJson preserves reserved own keys without prototype mutation', () => {
  const value = JSON.parse(
    '{"prototype":{"2":"two","10":"ten","__proto__":"nested"},"constructor":2,"__proto__":{"prototype":3,"polluted":true,"constructor":4}}',
  ) as unknown;

  assert.equal(
    canonicalJson(value),
    '{\n  "__proto__": {\n    "constructor": 4,\n    "polluted": true,\n    "prototype": 3\n  },\n  "constructor": 2,\n  "prototype": {\n    "10": "ten",\n    "2": "two",\n    "__proto__": "nested"\n  }\n}\n',
  );
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('canonicalJson rejects values outside the JSON data model', () => {
  assert.throws(() => canonicalJson({ bad: undefined }), /not valid JSON/i);
  assert.throws(() => canonicalJson({ bad: Number.NaN }), /not valid JSON/i);
});
