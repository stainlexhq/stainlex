import { readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import { hashOf, owned, OwnedSiteFixture, recordPath } from './owned-site.spec-support.js';

/**
 * The record of the files a build wrote under an owned prefix (ruling R38, M20 task 1542 fix round
 * 1): a leftover it lists is deleted when unchanged, and an edited or unlisted file is refused.
 */
describe('OutputFileWriterService with the owned file record', () => {
  let site: OwnedSiteFixture;

  beforeEach(async () => {
    site = await OwnedSiteFixture.create();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await site.dispose();
  });

  /** Replaces the record with one holding these entries, as a hand edit would. */
  async function plantRecord(files: ReadonlyArray<[string, string]>): Promise<void> {
    const entries = files.map(([path, content]) => ({ path, hash: hashOf(content) }));
    await site.plant(recordPath, JSON.stringify({ files: entries }));
  }

  it('records each owned file with the hash of its text, sorted, and writes the record last', async () => {
    const writtenPaths: string[] = [];
    const createFile = site.fileSystem.createFile.bind(site.fileSystem);
    vi.spyOn(site.fileSystem, 'createFile').mockImplementation(async (path, content) => {
      writtenPaths.push(path);
      return createFile(path, content);
    });

    await site.build([
      owned('verify.mjs', 'verify\n'),
      owned('index.ts', 'index\r\n'),
      owned('lib/a.ts', 'a\n'),
      { path: 'tsconfig.json', content: '{}\n', scaffold: { presentWhenAnyOf: [] } },
    ]);

    const expected = {
      files: [
        { path: 'index.ts', hash: hashOf('index\n') },
        { path: 'lib/a.ts', hash: hashOf('a\n') },
        { path: 'verify.mjs', hash: hashOf('verify\n') },
      ],
    };
    expect(await site.read(recordPath)).toBe(`${JSON.stringify(expected, null, 2)}\n`);
    expect(writtenPaths.at(-1)).toBe(site.resolve(recordPath));
  });

  it('writes nothing on an unchanged rebuild', async () => {
    const files = [owned('index.ts', 'index\n')];
    await site.build(files);
    const writeSpy = vi.spyOn(site.fileSystem, 'writeFile');
    const createSpy = vi.spyOn(site.fileSystem, 'createFile');

    await site.build(files);

    const siteWrites = writeSpy.mock.calls.filter(([path]) => path.startsWith(site.sitePath));
    expect([...siteWrites, ...createSpy.mock.calls]).toEqual([]);
  });

  it('deletes a listed, unchanged file this build no longer writes, and the folders it empties', async () => {
    await site.build([owned('index.ts', 'index\n'), owned('old/deep/gone.ts', 'gone\n')]);

    await site.build([owned('index.ts', 'index\n')]);

    expect(await readdir(site.resolve('src/stainlex'))).toEqual([
      'index.ts',
      'stainlex-files.json',
    ]);
    expect(await site.read(recordPath)).not.toContain('gone.ts');
  });

  it('deletes a listed file that a checkout gave CRLF line endings', async () => {
    await site.build([owned('index.ts', 'index\n'), owned('gone.ts', 'one\ntwo\n')]);
    await site.plant('src/stainlex/gone.ts', 'one\r\ntwo\r\n');
    await site.plant(recordPath, (await site.read(recordPath)).replaceAll('\n', '\r\n'));

    await site.build([owned('index.ts', 'index\n')]);

    expect(await site.holds('src/stainlex/gone.ts')).toBe(false);
  });

  it('refuses a leftover that was edited, saying what to do, and changes nothing', async () => {
    await site.build([owned('index.ts', 'index\n'), owned('gone.ts', 'gone\n')]);
    await site.plant('src/stainlex/gone.ts', 'my edit\n');

    const failure = site.build([owned('index.ts', 'new\n')]);

    await expect(failure).rejects.toBeInstanceOf(OutputPathNotOwnedException);
    await expect(failure).rejects.toThrow(
      /'src\/stainlex\/gone\.ts', which was edited after stainlex wrote it\. .*delete the file/,
    );
    await expect(failure).rejects.not.toThrow(/output_path/);
    expect(await site.read('src/stainlex/gone.ts')).toBe('my edit\n');
    expect(await site.read('src/stainlex/index.ts')).toBe('index\n');
  });

  it('refuses an edited file this build still writes', async () => {
    await site.build([owned('index.ts', 'index\n')]);
    await site.plant('src/stainlex/index.ts', 'my edit\n');

    await expect(site.build([owned('index.ts', 'new\n')])).rejects.toThrow(
      /'src\/stainlex\/index\.ts', which was edited after stainlex wrote it/,
    );
    expect(await site.read('src/stainlex/index.ts')).toBe('my edit\n');
  });

  it('refuses a file the record does not list, saying what to do', async () => {
    await site.build([owned('index.ts', 'index\n')]);
    await site.plant('src/stainlex/mine.ts', 'mine\n');

    await expect(site.build([owned('index.ts', 'new\n')])).rejects.toThrow(
      /'src\/stainlex\/mine\.ts', which stainlex did not write\. .*[Mm]ove/,
    );
    expect(await site.read('src/stainlex/mine.ts')).toBe('mine\n');
  });

  it('goes on after a crash that left new files and the old record', async () => {
    await site.build([owned('index.ts', 'index\n')]);
    await site.plant('src/stainlex/index.ts', 'new index\n');
    await site.plant('src/stainlex/lib/added.ts', 'added\n');

    await site.build([owned('index.ts', 'new index\n'), owned('lib/added.ts', 'added\n')]);

    expect(await site.read(recordPath)).toContain('lib/added.ts');
  });

  it('goes on after a crash that left an emptied folder', async () => {
    await site.build([owned('index.ts', 'index\n'), owned('old/gone.ts', 'gone\n')]);
    await rm(site.resolve('src/stainlex/old/gone.ts'));

    await site.build([owned('index.ts', 'index\n')]);

    expect(await site.holds('src/stainlex/old')).toBe(false);
  });

  it('keeps the new file of a case-only rename', async () => {
    await site.build([owned('Lib/Foo.ts', 'foo\n'), owned('index.ts', 'index\n')]);

    await site.build([owned('lib/foo.ts', 'foo\n'), owned('index.ts', 'index\n')]);

    expect(await site.read('src/stainlex/lib/foo.ts')).toBe('foo\n');
    expect(await readdir(site.resolve('src/stainlex'))).toEqual([
      'index.ts',
      'lib',
      'stainlex-files.json',
    ]);
    expect(await readdir(site.resolve('src/stainlex/lib'))).toEqual(['foo.ts']);
  });

  it('knows its own file when only the case on disk differs from the record, as Git can leave it', async () => {
    await site.build([owned('Foo.ts', 'foo\n'), owned('index.ts', 'index\n')]);
    await plantRecord([
      ['foo.ts', 'foo\n'],
      ['index.ts', 'index\n'],
    ]);

    await site.build([owned('foo.ts', 'new foo\n'), owned('index.ts', 'index\n')]);

    expect(await site.read('src/stainlex/foo.ts')).toBe('new foo\n');
    expect(await readdir(site.resolve('src/stainlex'))).not.toContain('Foo.ts');
  });

  it('never deletes outside the prefix, whatever the record says', async () => {
    const outsideFile = join(site.outsidePath, 'notes.md');
    await writeFile(outsideFile, 'notes\n');
    await site.plant('notes.md', 'notes\n');
    await site.plant('src/content/guide.md', 'notes\n');
    await site.build([owned('index.ts', 'index\n')]);
    await plantRecord([
      ['../../notes.md', 'notes\n'],
      ['../content/guide.md', 'notes\n'],
      ['lib/../../content/guide.md', 'notes\n'],
      [site.resolve('notes.md').replaceAll('\\', '/'), 'notes\n'],
      [outsideFile, 'notes\n'],
      ['index.ts', 'index\n'],
    ]);

    await site.build([owned('index.ts', 'new\n')]);

    expect(await site.read('src/stainlex/index.ts')).toBe('new\n');
    expect(await site.read('notes.md')).toBe('notes\n');
    expect(await site.read('src/content/guide.md')).toBe('notes\n');
    expect(await readdir(site.outsidePath)).toEqual(['notes.md']);
  });

  it.each([
    ['broken JSON', '<<<<<<< HEAD\n{'],
    ['another shape', '{ "files": { "index.ts": 1 } }'],
    ['an entry of another shape', '{ "files": [{ "path": 1 }] }'],
  ])('refuses a record that holds %s, saying what to do', async (_label, text) => {
    await site.build([owned('index.ts', 'index\n')]);
    await site.plant(recordPath, text);

    await expect(site.build([owned('index.ts', 'new\n')])).rejects.toThrow(
      /'src\/stainlex\/stainlex-files\.json', which is not a file record stainlex can read\. .*[Dd]elete/,
    );
    expect(await site.read('src/stainlex/index.ts')).toBe('index\n');
  });

  it('behaves as before with no record: replaces what it writes, refuses anything else', async () => {
    await site.plant('src/stainlex/index.ts', 'from an older stainlex\n');

    await site.build([owned('index.ts', 'new\n')]);
    await rm(site.resolve(recordPath));
    await site.plant('src/stainlex/old.ts', 'old\n');

    expect(await site.read('src/stainlex/index.ts')).toBe('new\n');
    await expect(site.build([owned('index.ts', 'newer\n')])).rejects.toThrow(
      /'src\/stainlex\/old\.ts', which stainlex did not write/,
    );
  });

  it('puts a deleted file back when a later write fails', async () => {
    await site.build([owned('index.ts', 'index\n'), owned('old/gone.ts', 'gone\n')]);
    const recordText = await site.read(recordPath);
    const prepared = await site.prepare([owned('index.ts', 'new\n')]);
    vi.spyOn(site.fileSystem, 'writeFile').mockRejectedValue(new Error('disk full'));

    await expect(site.writer.commit(prepared)).rejects.toThrow(/disk full/);

    expect(await site.read('src/stainlex/old/gone.ts')).toBe('gone\n');
    expect(await site.read('src/stainlex/index.ts')).toBe('index\n');
    expect(await site.read(recordPath)).toBe(recordText);
  });

  it('refuses a writer that produces the record itself', async () => {
    await expect(site.build([{ path: recordPath, content: '{}\n' }])).rejects.toThrow(
      /'src\/stainlex\/stainlex-files\.json' is the file record, which only the output writer writes/,
    );
  });
});
