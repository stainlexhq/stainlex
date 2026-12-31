import { describe, expect, it } from 'vitest';

import {
  removeGoStringLiterals,
  toGoStringLiteral,
  toGoStructTag,
} from './go-string-literal.constant.js';

describe('toGoStringLiteral (Go strconv.Quote rules)', () => {
  it('writes printable text as JSON.stringify does, so ordinary names are unchanged', () => {
    expect(toGoStringLiteral('account_id')).toBe('"account_id"');
    expect(toGoStringLiteral('x-request-id')).toBe('"x-request-id"');
    expect(toGoStringLiteral('café 😀')).toBe('"café 😀"');
  });

  it('escapes a quote, a backslash and a line break, as strconv.Quote does', () => {
    expect(toGoStringLiteral('say "hi"')).toBe('"say \\"hi\\""');
    expect(toGoStringLiteral('back\\slash')).toBe('"back\\\\slash"');
    expect(toGoStringLiteral('line\nbreak')).toBe('"line\\nbreak"');
    expect(toGoStringLiteral('a`b')).toBe('"a`b"');
  });

  it('escapes every rune Go does not print raw, byte for byte as strconv.Quote (checked with go1.27)', () => {
    expect(toGoStringLiteral('\x00\x07\x7f\u00a0\u200b\ufeff\u2028é😀\u{e0001}\ttab')).toBe(
      '"\\x00\\a\\x7f\\u00a0\\u200b\\ufeff\\u2028é😀\\U000e0001\\ttab"',
    );
  });

  it('writes a lone surrogate, which Go refuses as an escape, as the rune it encodes to', () => {
    expect(toGoStringLiteral('\ud800x')).toBe('"\\ufffdx"');
  });
});

describe('toGoStructTag', () => {
  it('keeps a tag without a backquote raw, byte for byte', () => {
    expect(toGoStructTag('json:"id,omitzero" api:"required"')).toBe(
      '`json:"id,omitzero" api:"required"`',
    );
  });

  it('writes a tag holding a backquote as an interpreted literal, so it cannot end the tag', () => {
    expect(toGoStructTag(`json:${toGoStringLiteral('a`b')}`)).toBe('"json:\\"a`b\\""');
  });
});

describe('removeGoStringLiterals', () => {
  it.each([
    ['acme.F("shared.Pet")', 'acme.F()'],
    [String.raw`[]string{"a\"b", "c\\", "", shared.Pet}`, '[]string{, , , shared.Pet}'],
    ['time.Date(2020, 1)', 'time.Date(2020, 1)'],
    [String.raw`a("b", "c\"`, String.raw`a(, "c\"`],
    ['', ''],
  ])('turns %s into %s', (code, expected) => {
    expect(removeGoStringLiterals(code)).toBe(expected);
  });

  it('removes what toGoStringLiteral writes, whatever the text', () => {
    for (const text of ['say "hi"', 'back\\', '\\"', 'line\nbreak', '\u2028']) {
      expect(removeGoStringLiterals(`F(${toGoStringLiteral(text)})`)).toBe('F()');
    }
  });

  it('takes no longer for a literal with many quotes that never ends', () => {
    const code = `"${String.raw`\"`.repeat(100_000)}`;
    const startedAt = performance.now();

    expect(removeGoStringLiterals(code)).toBe(code);
    expect(performance.now() - startedAt).toBeLessThan(500);
  });

  it('removes a literal of many megabytes', () => {
    expect(removeGoStringLiterals(`F("${'a'.repeat(20_000_000)}")`)).toBe('F()');
  });
});
