import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { platform } from 'node:process';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { McpResultFolderService } from './mcp-result-folder.service.js';

describe('McpResultFolderService', () => {
  let temporaryRoot: string;
  let service: McpResultFolderService;

  /** Writes a document, failing the spec when the folder is closed. */
  function write(text: string): string {
    const file = service.write(text);
    if (file === null) {
      throw new Error('the folder is closed');
    }
    return file;
  }

  beforeEach(() => {
    temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-result-folder-spec-'));
    for (const name of ['TMPDIR', 'TMP', 'TEMP']) {
      vi.stubEnv(name, temporaryRoot);
    }
    service = new McpResultFolderService();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('keeps each run in a private folder of its own, never the shared one', () => {
    mkdirSync(join(temporaryRoot, 'stainlex-mcp'));
    const file = write('{}');
    const otherFile = new McpResultFolderService().write('{}') ?? '';

    expect(readFileSync(file, 'utf8')).toBe('{}');
    expect(basename(dirname(file))).toMatch(/^stainlex-mcp-\w{6}$/u);
    expect(dirname(otherFile)).not.toBe(dirname(file));
    expect(readdirSync(join(temporaryRoot, 'stainlex-mcp'))).toEqual([]);
  });

  it.skipIf(platform === 'win32')('lets only its owner open the folder and the file', () => {
    const file = write('{}');

    expect(statSync(dirname(file)).mode & 0o777).toBe(0o700);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it('replaces a link at the file name instead of writing through it', () => {
    const file = write('{}');
    const elsewhere = join(temporaryRoot, 'elsewhere');
    mkdirSync(elsewhere);
    rmSync(file);
    symlinkSync(elsewhere, file, 'junction');

    expect(write('{}')).toBe(file);
    expect(lstatSync(file).isFile()).toBe(true);
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it('writes a file again when its content is no longer the document', () => {
    const file = write('{}');
    writeFileSync(file, '{"planted":true}');

    expect(write('{}')).toBe(file);
    expect(readFileSync(file, 'utf8')).toBe('{}');
  });

  it('leaves a file whose content is still the document untouched', () => {
    const file = write('{}');
    utimesSync(file, 1000, 1000);

    expect(write('{}')).toBe(file);
    expect(statSync(file).mtimeMs).toBe(1_000_000);
  });

  it('makes a new folder when a link took the place of its own', () => {
    const first = dirname(write('{}'));
    const elsewhere = join(temporaryRoot, 'elsewhere');
    mkdirSync(elsewhere);
    rmSync(first, { recursive: true });
    symlinkSync(elsewhere, first, 'junction');

    expect(dirname(write('{}'))).not.toBe(first);
    expect(readdirSync(elsewhere)).toEqual([]);
  });

  it('makes a new folder when another user owns the one at its name', () => {
    const otherOwner = userInfo().uid + 12_345;
    service = new McpResultFolderService(otherOwner);

    expect(dirname(write('{}'))).not.toBe(dirname(write('{}')));
  });

  it('makes a new folder when a cleaner removed the first', () => {
    const first = dirname(write('{}'));
    rmSync(first, { recursive: true });
    const second = dirname(write('{}'));

    expect(second).not.toBe(first);
    expect(readdirSync(second)).toHaveLength(1);
  });

  it('makes no folder before the first write, and removes it on close for good', () => {
    expect(readdirSync(temporaryRoot)).toEqual([]);
    write('{}');
    service.close();
    service.close();

    expect(service.write('{}')).toBeNull();
    expect(readdirSync(temporaryRoot)).toEqual([]);
  });
});
