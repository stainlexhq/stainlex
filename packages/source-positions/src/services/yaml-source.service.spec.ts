import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { YamlSyntaxException } from '../exceptions/yaml-syntax.exception.js';
import { YamlSourceService } from './yaml-source.service.js';

const file = 'stainless.yml';
const aliasBomb = readFileSync(
  new URL('../../../../test/fixtures/yaml/alias-bomb.yaml', import.meta.url),
);
const nestedSource = [
  'organization:',
  '  name: acme',
  'pagination:',
  '  - name: page',
  '    type: offset',
  '  - name: cursor',
  '',
].join('\n');

/** Encodes text as UTF-8, the way it sits on disk. */
function toBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

/** Runs a call that must throw, and returns what it threw. */
function captureError(call: () => void): Error {
  try {
    call();
  } catch (error) {
    if (error instanceof Error) {
      return error;
    }
  }
  throw new Error('Expected the call to throw an Error.');
}

describe('YamlSourceService', () => {
  const service = new YamlSourceService();

  it('reports the position of nested keys and sequence items', () => {
    const parsed = service.parse(file, toBytes(nestedSource));

    expect(parsed.positionOf(['organization', 'name'])).toEqual({ file, line: 2, column: 3 });
    expect(parsed.positionOf(['pagination', '1'])).toEqual({ file, line: 6, column: 5 });
    expect(parsed.positionOf(['pagination', '0', 'type'])).toEqual({ file, line: 5, column: 5 });
    expect(parsed.positionOf(['pagination', '2'])).toBeNull();
    expect(parsed.positionOf(['missing'])).toBeNull();
  });

  it('lists every key and sequence item in source order', () => {
    const parsed = service.parse(file, toBytes(nestedSource));

    expect(parsed.entries.map((entry) => [entry.segments.join('/'), entry.isSequenceItem])).toEqual(
      [
        ['organization', false],
        ['organization/name', false],
        ['pagination', false],
        ['pagination/0', true],
        ['pagination/0/name', false],
        ['pagination/0/type', false],
        ['pagination/1', true],
        ['pagination/1/name', false],
      ],
    );
  });

  it('keeps integer-like keys in source order', () => {
    const parsed = service.parse(file, toBytes('b: 1\n200: 2\n'));

    expect(parsed.entries.map((entry) => entry.segments[0])).toEqual(['b', '200']);
  });

  it('reports identical positions for CRLF input', () => {
    const lineFeed = service.parse(file, toBytes(nestedSource));
    const carriageReturnLineFeed = service.parse(
      file,
      toBytes(nestedSource.replaceAll('\n', '\r\n')),
    );

    expect(carriageReturnLineFeed.entries).toEqual(lineFeed.entries);
    expect(carriageReturnLineFeed.data).toEqual(lineFeed.data);
  });

  it('parses a BOM-prefixed file with positions counted from the first character', () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...toBytes('organization:\n  name: acme\n')]);

    const parsed = service.parse(file, withBom);

    expect(parsed.data).toEqual({ organization: { name: 'acme' } });
    expect(parsed.positionOf(['organization'])).toEqual({ file, line: 1, column: 1 });
  });

  it('reports a repeated key at its second occurrence, and keeps the last value as YAML does', () => {
    const parsed = service.parse(file, toBytes('a: 1\nb:\n  c: 2\n  c: 3\na: 4\n'));

    expect(parsed.duplicateKeys).toEqual([
      { segments: ['b', 'c'], position: { file, line: 4, column: 3 } },
      { segments: ['a'], position: { file, line: 5, column: 1 } },
    ]);
    expect(parsed.data).toEqual({ a: 4, b: { c: 3 } });
    expect(parsed.positionOf(['a'])).toEqual({ file, line: 5, column: 1 });
    expect(parsed.entries.map((entry) => entry.segments.join('/'))).toEqual(['a', 'b', 'b/c']);
  });

  it('follows an alias to the anchored node', () => {
    const parsed = service.parse(file, toBytes('a: &shared\n  k: 1\nb: *shared\n'));

    expect(parsed.data).toEqual({ a: { k: 1 }, b: { k: 1 } });
    expect(parsed.positionOf(['b', 'k'])).toEqual({ file, line: 2, column: 3 });
  });

  it('parses an empty document, or one with only comments, to null with no keys', () => {
    for (const source of ['', '# only a comment\n']) {
      const parsed = service.parse(file, toBytes(source));

      expect(parsed.data).toBeNull();
      expect(parsed.entries).toEqual([]);
      expect(parsed.duplicateKeys).toEqual([]);
      expect(parsed.positionOf(['organization'])).toBeNull();
    }
  });

  it('reads JSON, which is YAML', () => {
    const parsed = service.parse(file, toBytes('{\n  "organization": { "name": "acme" }\n}\n'));

    expect(parsed.data).toEqual({ organization: { name: 'acme' } });
    expect(parsed.positionOf(['organization', 'name'])).toEqual({ file, line: 2, column: 21 });
  });

  it('throws YamlSyntaxException carrying the position of the first syntax error', () => {
    const raised = captureError(() => service.parse(file, toBytes('a: [1, 2\nb: 3\n')));

    expect(raised).toBeInstanceOf(YamlSyntaxException);
    expect(raised.message).toMatch(/^stainless\.yml:2:1: /);
    if (raised instanceof YamlSyntaxException) {
      expect(raised.position).toEqual({ file, line: 2, column: 1 });
      expect(raised.reason).not.toBe('');
    }
  });

  it('throws YamlSyntaxException at the first alias for an alias bomb, keeping the parser reason', () => {
    const raised = captureError(() => service.parse(file, aliasBomb));

    expect(raised).toBeInstanceOf(YamlSyntaxException);
    if (raised instanceof YamlSyntaxException) {
      expect(raised.position).toEqual({ file, line: 5, column: 10 });
      expect(raised.reason).toMatch(/^Excessive alias count/);
    }
  });

  it('refuses a Git LFS pointer, naming the file and the command that downloads it', () => {
    const pointer = 'version https://git-lfs.github.com/spec/v1\noid sha256:0\nsize 12\n';

    const error = captureError(() => new YamlSourceService().parse(file, toBytes(pointer)));

    expect(error).toBeInstanceOf(YamlSyntaxException);
    expect(error.message).toContain('stainless.yml is a Git LFS pointer');
    expect(error.message).toContain('git lfs pull');
  });
});
