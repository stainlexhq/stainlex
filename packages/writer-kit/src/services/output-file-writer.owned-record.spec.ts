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
      scaffoldFiles: ['tsconfig.json'],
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

  /** The one way out a refusal gives, which never costs the user a file. */
  const wayOut =
    "stainlex rebuilds 'src/stainlex/' from scratch. Copy out any change you want to keep, move your own files somewhere else, delete 'src/stainlex/' and build again. If a formatter changed the files, exclude 'src/stainlex/' from it first.";

  /** Reads the message of a refused build. */
  async function readRefusal(failure: Promise<unknown>): Promise<string> {
    const error: unknown = await failure.then(
      () => null,
      (reason: unknown) => reason,
    );
    expect(error).toBeInstanceOf(OutputPathNotOwnedException);
    return error instanceof Error ? error.message : '';
  }

  it('refuses a leftover that was edited, saying what to do, and changes nothing', async () => {
    await site.build([owned('index.ts', 'index\n'), owned('gone.ts', 'gone\n')]);
    await site.plant('src/stainlex/gone.ts', 'my edit\n');

    const message = await readRefusal(site.build([owned('index.ts', 'new\n')]));

    expect(message).toContain(
      "1 file changed since stainlex wrote it, by an edit, a formatter or an interrupted build: 'src/stainlex/gone.ts'",
    );
    expect(message).toContain(wayOut);
    expect(message).not.toContain('did not write');
    expect(message).not.toContain('output_path');
    expect(await site.read('src/stainlex/gone.ts')).toBe('my edit\n');
    expect(await site.read('src/stainlex/index.ts')).toBe('index\n');
  });

  it('refuses an edited file this build still writes', async () => {
    await site.build([owned('index.ts', 'index\n')]);
    await site.plant('src/stainlex/index.ts', 'my edit\n');

    const message = await readRefusal(site.build([owned('index.ts', 'new\n')]));

    expect(message).toContain('1 file changed since stainlex wrote it');
    expect(await site.read('src/stainlex/index.ts')).toBe('my edit\n');
  });

  it('names every blocking file at once, the changed ones apart from the ones it did not write', async () => {
    const files = ['a.ts', 'b.ts', 'c.ts'].map((path) => owned(path, `${path}\n`));
    await site.build(files);
    await site.plant('src/stainlex/a.ts', 'a . ts\n');
    await site.plant('src/stainlex/c.ts', 'c . ts\n');
    await site.plant('src/stainlex/lib/mine.ts', 'mine\n');
    await site.plant('src/stainlex/notes.md', 'notes\n');

    const message = await readRefusal(site.build(files));

    expect(message).toContain(
      "2 files changed since stainlex wrote them, by an edit, a formatter or an interrupted build: 'src/stainlex/a.ts', 'src/stainlex/c.ts'",
    );
    expect(message).toContain(
      "2 files stainlex did not write: 'src/stainlex/lib/mine.ts', 'src/stainlex/notes.md'",
    );
    expect(message).not.toContain("'src/stainlex/b.ts'");
    expect(message).toContain(wayOut);
  });

  it('goes on once the user followed the way out', async () => {
    await site.build([owned('index.ts', 'index\n')]);
    await site.plant('src/stainlex/index.ts', 'my edit\n');
    await rm(site.resolve('src/stainlex'), { recursive: true });

    await site.build([owned('index.ts', 'new\n')]);

    expect(await site.read('src/stainlex/index.ts')).toBe('new\n');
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
    ['a scaffold list of another shape', '{ "files": [], "scaffoldFiles": [1] }'],
  ])('refuses a record that holds %s, saying what to do', async (_label, text) => {
    await site.build([owned('index.ts', 'index\n')]);
    await site.plant(recordPath, text);

    const message = await readRefusal(site.build([owned('index.ts', 'new\n')]));

    expect(message).toContain(`'${recordPath}', which is not a file record stainlex can read`);
    expect(message).toContain(wayOut);
    expect(await site.read('src/stainlex/index.ts')).toBe('index\n');
  });

  it('refuses a folder where the record goes, and names what is in it', async () => {
    await site.plant(`${recordPath}/mine.md`, 'mine\n');

    const message = await readRefusal(site.build([owned('index.ts', 'new\n')]));

    expect(message).toContain(`'${recordPath}', which is not a file record stainlex can read`);
    expect(message).toContain(`1 file stainlex did not write: '${recordPath}/mine.md'`);
  });

  it('never overwrites an edit after the record is deleted', async () => {
    await site.build([owned('index.ts', 'index\n')]);
    await site.plant('src/stainlex/index.ts', 'my edit\n');
    await rm(site.resolve(recordPath));

    const message = await readRefusal(site.build([owned('index.ts', 'new\n')]));

    expect(message).toContain('1 file changed since stainlex wrote it');
    expect(await site.read('src/stainlex/index.ts')).toBe('my edit\n');
  });

  it('with no record, accepts only files that already hold the text it is about to write', async () => {
    await site.plant('src/stainlex/index.ts', 'index\n');

    await site.build([owned('index.ts', 'index\n'), owned('new.ts', 'new\n')]);

    expect(await site.read(recordPath)).toContain('index.ts');
  });

  it('refuses a file it cannot read, as one that changed', async () => {
    await site.build([owned('index.ts', 'index\n')]);
    vi.spyOn(site.fileSystem, 'readFile').mockRejectedValue(new Error('EACCES'));

    const message = await readRefusal(site.build([owned('index.ts', 'new\n')]));

    expect(message).toContain('is not a file record stainlex can read');
    expect(message).toContain('1 file changed since stainlex wrote it');
  });

  it('names a scaffold file that an interrupted first build may have left half written', async () => {
    const config = {
      path: 'astro.config.mjs',
      content: 'export default {\n  title,\n};\n',
      scaffold: { presentWhenAnyOf: [] },
    };
    await site.plant('astro.config.mjs', 'export default {\n  ti');

    const interrupted = await site.build([config, owned('index.ts', 'index\n')]);
    const rebuilt = await site.build([config, owned('index.ts', 'index\n')]);

    expect(interrupted.halfWrittenScaffoldPaths).toEqual(['astro.config.mjs']);
    expect(await site.read('astro.config.mjs')).toBe('export default {\n  ti');
    // A finished build has left its record, so a shorter file is the user's own choice.
    expect(rebuilt.halfWrittenScaffoldPaths).toEqual([]);
  });

  const home = {
    path: 'index.mdx',
    content: 'home\n',
    scaffold: { presentWhenAnyOf: ['index.md'] },
  };

  it('never brings back a scaffold file the user deleted, and says which', async () => {
    await site.build([home, owned('index.ts', 'index\n')]);
    await rm(site.resolve('index.mdx'));

    const rebuilt = await site.build([home, owned('index.ts', 'new\n')]);
    const again = await site.build([home, owned('index.ts', 'new\n')]);

    expect(await site.holds('index.mdx')).toBe(false);
    for (const { keptScaffolds } of [rebuilt, again]) {
      expect(keptScaffolds).toEqual([{ file: home, text: null, isDeletedByUser: true }]);
    }
  });

  it('never brings back a scaffold file it left to the user before', async () => {
    await site.plant('index.md', 'my home\n');
    await site.build([home, owned('index.ts', 'index\n')]);
    await rm(site.resolve('index.md'));

    await site.build([home, owned('index.ts', 'index\n')]);

    expect(await site.holds('index.mdx')).toBe(false);
  });

  it('writes a scaffold file that is new in this version, and one whose line was deleted', async () => {
    const config = { path: 'site.mjs', content: 'site\n', scaffold: { presentWhenAnyOf: [] } };
    await site.build([home, owned('index.ts', 'index\n')]);
    await rm(site.resolve('index.mdx'));
    await site.build([home, config, owned('index.ts', 'index\n')]);
    expect(await site.read('site.mjs')).toBe('site\n');
    expect(await site.holds('index.mdx')).toBe(false);
    await rm(site.resolve('site.mjs'));
    // The last line of the list: what is left ends in a comma, which JSON does not allow.
    const record = await site.read(recordPath);
    await site.plant(recordPath, record.replace(/^ *"site\.mjs"\n/m, ''));
    expect(await site.read(recordPath)).toContain('"index.mdx",\n  ]');

    await site.build([home, config, owned('index.ts', 'index\n')]);

    expect(await site.read('site.mjs')).toBe('site\n');
    expect(await site.holds('index.mdx')).toBe(false);
  });

  it('keeps a deletion through the way out of a refusal', async () => {
    await site.build([home, owned('index.ts', 'index\n')]);
    await rm(site.resolve('index.mdx'));
    await site.plant('src/stainlex/index.ts', 'formatted\n');

    const message = await readRefusal(site.build([home, owned('index.ts', 'index\n')]));
    expect(message).toContain(
      "delete everything in 'src/stainlex/' except 'stainlex-files.json' and build again",
    );
    await rm(site.resolve('src/stainlex/index.ts'));
    await site.build([home, owned('index.ts', 'index\n')]);

    expect(await site.read('src/stainlex/index.ts')).toBe('index\n');
    expect(await site.holds('index.mdx')).toBe(false);
  });

  it('writes a half-written scaffold file again once the user deletes it, as its report says', async () => {
    await site.plant('index.mdx', 'ho');
    await site.build([home, owned('index.ts', 'index\n')]);
    await rm(site.resolve('index.mdx'));

    await site.build([home, owned('index.ts', 'index\n')]);

    expect(await site.read('index.mdx')).toBe('home\n');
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
