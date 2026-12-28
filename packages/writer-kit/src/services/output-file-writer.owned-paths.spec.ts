import { mkdir, mkdtemp, open, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import { OutputWriteFailedException } from '../exceptions/output-write-failed.exception.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import { NodeFileSystem } from './node.file-system.js';
import { OutputFileWriterService } from './output-file-writer.service.js';

const ownedPaths = ['src/stainlex/'];

/**
 * A writer that owns part of its output path and scaffolds the rest (M20 D222, task 1542): the
 * per-prefix ownership refusal, the scaffold rule and the per-file sync with its backups outside
 * the site.
 */
describe('OutputFileWriterService with owned paths', () => {
  let workDirectory: string;
  let sitePath: string;
  let fileSystem: NodeFileSystem;
  let writer: OutputFileWriterService;

  beforeEach(async () => {
    workDirectory = await mkdtemp(join(tmpdir(), 'stainlex-owned-paths-'));
    sitePath = join(workDirectory, 'docs');
    fileSystem = new NodeFileSystem();
    writer = new OutputFileWriterService(fileSystem, { nextFloat: (): number => 0.5 });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(workDirectory, { recursive: true, force: true });
  });

  /** Plants a file in the site, creating its directories. */
  async function plant(path: string, content: string): Promise<void> {
    const filePath = join(sitePath, ...path.split('/'));
    await mkdir(dirname(filePath), { recursive: true });
    await writeFile(filePath, content);
  }

  /** Reads a file of the site. */
  async function readSite(path: string): Promise<string> {
    return readFile(join(sitePath, ...path.split('/')), 'utf8');
  }

  /** Prepares and commits the files with the owned paths, returning what was prepared. */
  async function build(files: readonly IOutputFile[]): Promise<readonly string[]> {
    const prepared = await writer.prepare(sitePath, files, ownedPaths);
    await writer.commit(prepared);
    return prepared.keptScaffolds.map(({ file }) => file.path);
  }

  const astroConfig: IOutputFile = {
    path: 'astro.config.mjs',
    content: 'generated config\n',
    scaffold: { presentWhenAnyOf: ['astro.config.ts'] },
  };

  it('swaps the whole output path when ownedPaths is null', async () => {
    await plant('old.ts', 'old\n');
    const renameSpy = vi.spyOn(fileSystem, 'rename');

    const prepared = await writer.prepare(sitePath, [{ path: 'old.ts', content: 'new\n' }], null);
    await writer.commit(prepared);

    expect(prepared).toMatchObject({ ownedPaths: null, keptScaffolds: [] });
    expect(prepared.temporaryPath).toBe(`${prepared.rootPath}.stainlex-tmp-i0000000`);
    expect(renameSpy.mock.calls.map(([from]) => from)).toEqual([
      prepared.rootPath,
      prepared.temporaryPath,
    ]);
    expect(await readSite('old.ts')).toBe('new\n');
  });

  it('swaps only the owned prefix and leaves other files alone', async () => {
    await plant('.git/HEAD', 'ref: main\n');
    await plant('src/content/docs/guide.md', 'my guide\n');
    await plant('node_modules/astro/package.json', '{}\n');
    await build([
      { path: 'src/stainlex/sdk.json', content: 'old\n' },
      { path: 'src/stainlex/index.ts', content: 'same\n' },
    ]);
    const writeSpy = vi.spyOn(fileSystem, 'writeFile');
    const createSpy = vi.spyOn(fileSystem, 'createFile');

    await build([
      { path: 'src/stainlex/sdk.json', content: 'new\n' },
      { path: 'src/stainlex/index.ts', content: 'same\n' },
      { path: 'src/stainlex/lib/routes.ts', content: 'routes\n' },
    ]);

    expect(await readSite('src/stainlex/sdk.json')).toBe('new\n');
    expect(await readSite('src/stainlex/lib/routes.ts')).toBe('routes\n');
    expect(await readSite('src/content/docs/guide.md')).toBe('my guide\n');
    expect(await readSite('.git/HEAD')).toBe('ref: main\n');
    expect(await readSite('node_modules/astro/package.json')).toBe('{}\n');
    const siteWrites = writeSpy.mock.calls
      .map(([path]) => path)
      .filter((path) => path.startsWith(sitePath));
    expect(siteWrites).toEqual([
      join(sitePath, 'src', 'stainlex', 'sdk.json'),
      join(sitePath, 'src', 'stainlex', 'stainlex-files.json'),
    ]);
    expect(createSpy.mock.calls.map(([path]) => path)).toEqual([
      join(sitePath, 'src', 'stainlex', 'lib', 'routes.ts'),
    ]);
  });

  it('writes a scaffold file once when it is absent', async () => {
    const keptScaffoldPaths = await build([astroConfig]);

    expect(keptScaffoldPaths).toEqual([]);
    expect(await readSite('astro.config.mjs')).toBe('generated config\n');
  });

  it('never rewrites an existing scaffold file', async () => {
    await plant('astro.config.mjs', 'my config\n');

    const keptScaffoldPaths = await build([
      astroConfig,
      { path: 'src/stainlex/sdk.json', content: '{}\n' },
    ]);

    expect(keptScaffoldPaths).toEqual(['astro.config.mjs']);
    expect(await readSite('astro.config.mjs')).toBe('my config\n');
  });

  it('keeps a scaffold file the user created between prepare and commit', async () => {
    const prepared = await writer.prepare(sitePath, [astroConfig], ownedPaths);
    await plant('astro.config.mjs', 'mine now\n');

    await writer.commit(prepared);

    expect(await readSite('astro.config.mjs')).toBe('mine now\n');
  });

  it('skips a scaffold file when an equivalent exists', async () => {
    await plant('astro.config.ts', 'typed config\n');

    const keptScaffoldPaths = await build([astroConfig]);

    expect(keptScaffoldPaths).toEqual(['astro.config.mjs']);
    expect(await readdir(sitePath)).toEqual(['astro.config.ts']);
  });

  it('refuses foreign files only under the owned prefix', async () => {
    await plant('src/content/docs/guide.md', 'mine\n');
    await expect(
      build([{ path: 'src/stainlex/sdk.json', content: '{}\n' }]),
    ).resolves.toBeDefined();

    await plant('src/stainlex/mine.ts', 'hand-written\n');
    const failure = build([{ path: 'src/stainlex/sdk.json', content: '{"a":1}\n' }]);

    await expect(failure).rejects.toBeInstanceOf(OutputPathNotOwnedException);
    await expect(failure).rejects.toThrow(
      /1 file stainlex did not write: 'src\/stainlex\/mine\.ts'/,
    );
    expect(await readSite('src/stainlex/sdk.json')).toBe('{}\n');
  });

  it('refuses a file that is neither owned nor a scaffold file, writing nothing', async () => {
    const failure = build([{ path: 'package.json', content: '{}\n' }]);

    await expect(failure).rejects.toBeInstanceOf(OutputWriteFailedException);
    await expect(failure).rejects.toThrow(/'package\.json' is outside the owned paths/);
    expect(await readdir(workDirectory)).toEqual([]);
  });

  it('restores the previous owned files on a failed write', async () => {
    await build([
      { path: 'src/stainlex/a.ts', content: 'old a\n' },
      { path: 'src/stainlex/b.ts', content: 'old b\n' },
    ]);
    const prepared = await writer.prepare(
      sitePath,
      [
        { path: 'src/stainlex/a.ts', content: 'new a\n' },
        { path: 'src/stainlex/b.ts', content: 'new b\n' },
        { path: 'src/stainlex/c.ts', content: 'new c\n' },
      ],
      ownedPaths,
    );
    const original = fileSystem.createFile.bind(fileSystem);
    vi.spyOn(fileSystem, 'createFile').mockImplementation(async (path, content) => {
      if (path === join(sitePath, 'src', 'stainlex', 'c.ts')) {
        throw new Error('disk full');
      }
      return original(path, content);
    });

    const failure = writer.commit(prepared);

    await expect(failure).rejects.toBeInstanceOf(OutputWriteFailedException);
    await expect(failure).rejects.toThrow(/disk full/);
    expect(await readSite('src/stainlex/a.ts')).toBe('old a\n');
    expect(await readSite('src/stainlex/b.ts')).toBe('old b\n');
    expect(await readdir(join(sitePath, 'src', 'stainlex'))).toEqual([
      'a.ts',
      'b.ts',
      'stainlex-files.json',
    ]);
    expect(await fileSystem.exists(prepared.temporaryPath)).toBe(false);
    expect(await fileSystem.exists(prepared.backupPath)).toBe(false);
  });

  it('leaves no staging or backup directory under the site root', async () => {
    await build([{ path: 'src/stainlex/sdk.json', content: 'old\n' }]);

    const prepared = await writer.prepare(
      sitePath,
      [{ path: 'src/stainlex/sdk.json', content: 'new\n' }, astroConfig],
      ownedPaths,
    );
    const stagingPaths = [prepared.temporaryPath, prepared.backupPath];
    await writer.commit(prepared);

    expect(stagingPaths.every((path) => !path.startsWith(workDirectory))).toBe(true);
    expect(await readdir(workDirectory)).toEqual(['docs']);
    expect((await fileSystem.listEntries(sitePath)).map(({ path }) => path)).toEqual([
      'astro.config.mjs',
      'src',
      'src/stainlex',
      'src/stainlex/sdk.json',
      'src/stainlex/stainlex-files.json',
    ]);
    expect(await Promise.all(stagingPaths.map((path) => fileSystem.exists(path)))).toEqual([
      false,
      false,
    ]);
  });

  it('discard deletes the staging and backup directories and leaves the site alone', async () => {
    await build([{ path: 'src/stainlex/sdk.json', content: 'old\n' }]);
    const prepared = await writer.prepare(
      sitePath,
      [{ path: 'src/stainlex/sdk.json', content: 'new\n' }],
      ownedPaths,
    );

    await writer.discard(prepared);

    expect(await readSite('src/stainlex/sdk.json')).toBe('old\n');
    expect(await fileSystem.exists(prepared.temporaryPath)).toBe(false);
    expect(await fileSystem.exists(prepared.backupPath)).toBe(false);
  });

  it('syncs while a file under the owned prefix is held open', async () => {
    await build([{ path: 'src/stainlex/sdk.json', content: 'old\n' }]);
    const handle = await open(join(sitePath, 'src', 'stainlex', 'sdk.json'), 'r');
    try {
      await build([{ path: 'src/stainlex/sdk.json', content: 'new\n' }]);
    } finally {
      await handle.close();
    }

    expect(await readSite('src/stainlex/sdk.json')).toBe('new\n');
  });

  it('refuses an owned path that is not a directory prefix', async () => {
    await expect(
      writer.prepare(sitePath, [{ path: 'src/a.ts', content: 'a\n' }], ['src']),
    ).rejects.toThrow(/owned path 'src' is not a relative POSIX directory prefix/);
  });
});
