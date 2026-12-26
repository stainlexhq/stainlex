import { describe, expect, it } from 'vitest';

import { YamlEditService } from './yaml-edit.service.js';

const source = [
  '# The acme SDK.',
  'organization: { name: acme }',
  'diagnostics:',
  '  ignored:',
  '    Model/Recommended: true # kept',
  '    OpenAPISpecFatalError: true',
  'targets:',
  '  typescript: { package_name: acme }',
  '',
].join('\n');

describe('YamlEditService', () => {
  const service = new YamlEditService();

  it('removes a nested key and keeps every comment, key and its order', () => {
    expect(service.removeIn(source, ['diagnostics', 'ignored', 'OpenAPISpecFatalError'])).toBe(
      source.replace('    OpenAPISpecFatalError: true\n', ''),
    );
  });

  it('leaves an empty flow mapping when the last key of a mapping is removed', () => {
    const removed = service.removeIn(source, ['diagnostics', 'ignored', 'Model/Recommended']);

    expect(service.removeIn(removed, ['diagnostics', 'ignored', 'OpenAPISpecFatalError'])).toBe(
      source.replace(/ {2}ignored:\n(?: {4}.*\n)+/, '  ignored: {}\n'),
    );
  });

  it('adds an absent top-level key after the last one', () => {
    expect(service.setIn(source, ['readme'], {})).toBe(`${source}readme: {}\n`);
  });

  it('is idempotent: removing an absent key or setting a held value changes nothing', () => {
    const withReadme = service.setIn(source, ['readme'], {});

    expect(service.removeIn(source, ['diagnostics', 'ignored', 'Absent'])).toBe(source);
    expect(service.setIn(withReadme, ['readme'], {})).toBe(withReadme);
  });

  it('writes several values in one pass, a later edit winning, as setIn one by one would', () => {
    const edits = [
      { segments: ['organization', 'name'], value: 'acme' },
      { segments: ['readme', 'example_requests'], value: {} },
      { segments: ['organization', 'name'], value: 'globex' },
    ];
    const oneByOne = edits.reduce(
      (text, { segments, value }) => service.setIn(text, segments, value),
      'edition: 2025-10-10\n',
    );

    expect(service.setEachIn('edition: 2025-10-10\n', edits)).toBe(oneByOne);
    expect(oneByOne).toBe(
      'edition: 2025-10-10\norganization:\n  name: globex\nreadme:\n  example_requests: {}\n',
    );
  });

  it('adds the missing parents of an absent nested key', () => {
    expect(service.setIn('name: acme\n', ['readme', 'example_requests'], {})).toBe(
      'name: acme\nreadme:\n  example_requests: {}\n',
    );
  });

  it('addresses a sequence item by its index as a string segment', () => {
    const text = 'pagination:\n  - name: page # first\n  - name: cursor\n';

    expect(service.removeIn(text, ['pagination', '0', 'name'])).toBe(
      'pagination:\n  - {}\n  - name: cursor\n',
    );
    expect(service.setIn(text, ['pagination', '1', 'extra'], {})).toBe(
      'pagination:\n  - name: page # first\n  - name: cursor\n    extra: {}\n',
    );
  });

  it('treats a key with a dot as one name', () => {
    const text = 'ignored:\n  Config/Odd.Code: true\n  Odd: { Code: true }\n';

    expect(service.removeIn(text, ['ignored', 'Config/Odd.Code'])).toBe(
      'ignored:\n  Odd: { Code: true }\n',
    );
  });

  it.each([
    [
      'a block mapping',
      'targets:\n  cli:\n    publish:\n      homebrew: {  tap_repo: a/b  } # tap\n  go: {  }\n',
      'targets:\n  cli:\n    publish:\n      homebrew: {  tap_repo: a/b  } # tap\n    skip: true\n  go: {  }\n',
    ],
    [
      'a flow mapping',
      'targets:\n  cli: { binary_name: acme }\n',
      'targets:\n  cli: { binary_name: acme, skip: true }\n',
    ],
    ['an empty mapping', 'targets:\n  cli: {}\n', 'targets:\n  cli: { skip: true }\n'],
    [
      'a key already there',
      'targets:\n  cli:\n    skip: false\n',
      'targets:\n  cli:\n    skip: true\n',
    ],
  ])('inserts a scalar into %s and keeps every other byte', (_, text, expected) => {
    expect(service.insertIn(text, ['targets', 'cli', 'skip'], true)).toBe(expected);
  });

  it('removes every copy of a repeated key, so whichever copy was read is gone', () => {
    const text = 'ignored:\n  FatalError: true\n  Kept: true\n  FatalError: true\n';

    expect(service.removeIn(text, ['ignored', 'FatalError'])).toBe('ignored:\n  Kept: true\n');
  });

  it('reports whether a key is present', () => {
    expect(service.hasIn(source, ['targets', 'typescript'])).toBe(true);
    expect(service.hasIn(source, ['targets', 'node'])).toBe(false);
  });

  it('reads a string value, and null for an absent key or a non-string', () => {
    expect(service.readStringIn(source, ['targets', 'typescript', 'package_name'])).toBe('acme');
    expect(service.readStringIn('a: { b: 1 }', ['a', 'b'])).toBeNull();
    expect(service.readStringIn('a: 1', ['z'])).toBeNull();
  });

  it('renames a key in place, keeping its value, its comment and its siblings', () => {
    expect(
      service.renameKey(source, ['diagnostics', 'ignored', 'Model/Recommended'], 'Model/Other'),
    ).toBe(source.replace('Model/Recommended', 'Model/Other'));
  });

  it('leaves the text alone when the key to rename is absent', () => {
    expect(service.renameKey(source, ['targets', 'node'], 'typescript')).toBe(source);
  });

  it('prints comments above keys, one # line per text line, and nothing else changes', () => {
    const value = { a: { b: 1, c: [1, 2] }, d: 'x' };
    const comments = [
      { segments: ['a'], text: 'init: first' },
      { segments: ['a', 'c'], text: 'init: nested\nd: injected' },
      { segments: ['missing'], text: 'ignored' },
    ];

    const text = service.stringify(value, comments);

    expect(text).toBe(
      [
        '# init: first',
        'a:',
        '  b: 1',
        '  # init: nested',
        '  # d: injected',
        '  c:',
        '    - 1',
        '    - 2',
        'd: x',
        '',
      ].join('\n'),
    );
    expect(service.stringify(value, [])).toBe(
      text
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('#'))
        .join('\n'),
    );
  });

  it('moves a key with its value and comment, adding the destination parents, and is idempotent', () => {
    const text = ['a:', '  b: 1 # keep', '  c: 2', 'd: x', ''].join('\n');

    const moved = service.moveIn(text, ['a', 'b'], ['e', 'f', 'b']);

    expect(moved).toBe(['a:', '  c: 2', 'd: x', 'e:', '  f:', '    b: 1 # keep', ''].join('\n'));
    expect(service.moveIn(moved, ['a', 'b'], ['e', 'f', 'b'])).toBe(moved);
  });

  it('moves the comment line above the key with it and leaves the next sibling its own', () => {
    const text = ['a:', '  # about b', '  b: 1', '  # about c', '  c: 2', ''].join('\n');

    const moved = service.moveIn(text, ['a', 'b'], ['e', 'b']);

    expect(moved).toBe(
      ['a:', '  # about c', '  c: 2', 'e:', '  # about b', '  b: 1', ''].join('\n'),
    );
  });
});
