import { CONTRACT_LIMITS } from './contract-limits.js';

/**
 * Parse JSON while retaining object member occurrences long enough to reject
 * duplicate keys. JSON.parse alone cannot do this because it overwrites them.
 */
export function parseStrictJson(text: string): unknown {
  let offset = 0;
  let memberElements = 0;

  const fail = (message: string): never => {
    throw new SyntaxError(`${message} at offset ${offset}`);
  };
  const whitespace = (): void => {
    while (offset < text.length && /[\u0009\u000a\u000d\u0020]/.test(text[offset]!)) offset += 1;
  };
  const stringToken = (): string => {
    if (text[offset] !== '"') fail('Expected JSON string');
    const start = offset++;
    while (offset < text.length) {
      const code = text.charCodeAt(offset++);
      if (code === 0x22) {
        const token = text.slice(start, offset);
        let decoded: string;
        try {
          decoded = JSON.parse(token) as string;
        } catch {
          return fail('Invalid JSON string');
        }
        if (decoded.length > CONTRACT_LIMITS.stringCodeUnits) fail('JSON string length limit exceeded');
        return decoded;
      }
      if (code < 0x20) fail('Unescaped control character in JSON string');
      if (code === 0x5c) {
        const escape = text[offset++];
        if (escape === 'u') {
          if (!/^[0-9a-fA-F]{4}$/.test(text.slice(offset, offset + 4))) fail('Invalid Unicode escape');
          offset += 4;
        } else if (!escape || !'"\\/bfnrt'.includes(escape)) {
          fail('Invalid JSON escape');
        }
      }
    }
    return fail('Unterminated JSON string');
  };
  const countMemberElement = (): void => {
    memberElements += 1;
    if (memberElements > CONTRACT_LIMITS.jsonMemberElementCount) {
      fail('JSON member/element count limit exceeded');
    }
  };

  const value = (depth: number): void => {
    whitespace();
    const character = text[offset];
    if (character === '"') {
      stringToken();
      return;
    }
    if (character === '{') {
      container(depth, true);
      return;
    }
    if (character === '[') {
      container(depth, false);
      return;
    }
    for (const literal of ['true', 'false', 'null']) {
      if (text.startsWith(literal, offset)) {
        offset += literal.length;
        return;
      }
    }
    const number = text.slice(offset).match(/^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?/)?.[0];
    if (number) {
      offset += number.length;
      return;
    }
    fail('Invalid JSON value');
  };

  const container = (depth: number, object: boolean): void => {
    if (depth >= CONTRACT_LIMITS.nestingDepth) fail('JSON nesting depth limit exceeded');
    offset += 1;
    whitespace();
    const closing = object ? '}' : ']';
    if (text[offset] === closing) {
      offset += 1;
      return;
    }
    const keys = new Set<string>();
    let entries = 0;
    while (true) {
      if (object) {
        whitespace();
        const key = stringToken();
        if (keys.has(key)) fail(`Duplicate key ${JSON.stringify(key)}`);
        keys.add(key);
        countMemberElement();
        whitespace();
        if (text[offset++] !== ':') fail('Expected colon after object key');
      } else {
        countMemberElement();
      }
      entries += 1;
      if (entries > CONTRACT_LIMITS.jsonContainerEntries) fail('JSON container entry limit exceeded');
      value(depth + 1);
      whitespace();
      if (text[offset] === closing) {
        offset += 1;
        return;
      }
      if (text[offset++] !== ',') fail(`Expected comma or ${closing}`);
      whitespace();
    }
  };

  value(0);
  whitespace();
  if (offset !== text.length) fail('Trailing content after JSON value');
  return JSON.parse(text) as unknown;
}
