import { describe, expect, it } from 'vitest';

import type { IFileSystemEntry } from '../interfaces/i-file-system-entry.js';
import { isScriptLockFile, isScriptOutput } from './script-output.constant.js';

/** A listed entry; a path that ends in a slash is a directory's. */
const toEntry = (path: string): IFileSystemEntry => ({
  path: path.replace(/\/$/, ''),
  isDirectory: path.endsWith('/'),
  isLink: false,
});

describe('isScriptOutput (R-L, R90)', () => {
  it.each([
    ['petstore', '/petstore', true],
    ['petstore/', '/petstore', false],
    ['petstore/custom.go', '/petstore', false],
    ['cmd/petstore', '/petstore', false],
    ['petstore.exe', '/petstore', false],
    ['man/', '/man/man1/petstore.1', true],
    ['man/man1/', '/man/man1/petstore.1', true],
    ['man/man1/petstore.1', '/man/man1/petstore.1', true],
    ['man/man1/petstore.1.gz', '/man/man1/petstore.1', false],
    ['man/guide.md', '/man/man1/petstore.1', false],
    ['man/man2/', '/man/man1/petstore.1', false],
    ['docs/man/', '/man/man1/petstore.1', false],
    ['man', '/man/man1/petstore.1', false],
    ['dist/', '/dist/', true],
    ['dist/index.js', '/dist/', true],
    ['dist', '/dist/', false],
    ['src/dist/index.ts', '/dist/', false],
    ['node_modules/', 'node_modules/', true],
    ['packages/mcp-server/node_modules/zod/index.js', 'node_modules/', true],
    ['src/acme/__pycache__/', '__pycache__/*.pyc', true],
    ['src/acme/__pycache__/x.pyc', '__pycache__/*.pyc', true],
    ['src/acme/__pycache__/notes.md', '__pycache__/*.pyc', false],
    ['xstdy.log', '.stdy.log', false],
    ['packages/mcp-server/dist/', '/packages/*/dist/', true],
    ['packages/mcp-server/src/dist/', '/packages/*/dist/', false],
  ])('%s under %s: %s', (path, pattern, expected) => {
    expect(isScriptOutput(toEntry(path), ['/never', pattern])).toBe(expected);
  });

  it('takes a linked folder for the folder', () => {
    const link: IFileSystemEntry = { path: 'node_modules', isDirectory: false, isLink: true };

    expect(isScriptOutput(link, ['node_modules/'])).toBe(true);
  });
});

describe('isScriptLockFile (R90)', () => {
  const patterns = ['node_modules/', '/package-lock.json', '/petstore'];

  it.each([
    ['package-lock.json', true],
    ['package-lock.json/', false],
    ['node_modules/zod/package-lock.json', false],
    ['yarn.lock', false],
    ['petstore', false],
  ])('%s: %s', (path, expected) => {
    expect(isScriptLockFile(toEntry(path), patterns)).toBe(expected);
  });
});
