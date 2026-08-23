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

test('canonicalJson rejects values outside the JSON data model', () => {
  assert.throws(() => canonicalJson({ bad: undefined }), /not valid JSON/i);
  assert.throws(() => canonicalJson({ bad: Number.NaN }), /not valid JSON/i);
});
