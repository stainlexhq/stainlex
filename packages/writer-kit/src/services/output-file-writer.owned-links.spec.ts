import { lstat, mkdir, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import { owned, OwnedSiteFixture } from './owned-site.spec-support.js';

const isWindows = process.platform === 'win32';

const astroConfig: IOutputFile = {
  path: 'astro.config.mjs',
  content: 'generated config\n',
  scaffold: { presentWhenAnyOf: ['astro.config.ts'] },
};

/**
 * No build writes or deletes through a link (M20 task 1542 fix round 1, P5). Directories are linked
 * with junctions, which Windows allows without a privilege; a file link needs one, so those cases run
 * on POSIX only.
 */
describe('OutputFileWriterService with owned paths and links', () => {
  let site: OwnedSiteFixture;

  beforeEach(async () => {
    site = await OwnedSiteFixture.create();
    await writeFile(join(site.outsidePath, 'sdk.json'), 'the user file\n');
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await site.dispose();
  });

  /** Links a path of the site to a directory. */
  async function linkDirectory(path: string, target: string): Promise<void> {
    await mkdir(join(site.resolve(path), '..'), { recursive: true });
    await symlink(target, site.resolve(path), 'junction');
  }

  /** Expects a build to be refused with the folder outside the site unchanged. */
  async function expectRefused(failure: Promise<unknown>, message: RegExp): Promise<void> {
    await expect(failure).rejects.toBeInstanceOf(OutputPathNotOwnedException);
    await expect(failure).rejects.toThrow(message);
    expect(await readdir(site.outsidePath)).toEqual(['sdk.json']);
    expect(await readFile(join(site.outsidePath, 'sdk.json'), 'utf8')).toBe('the user file\n');
  }

  it('refuses an owned prefix that is a link', async () => {
    await linkDirectory('src/stainlex', site.outsidePath);

    await expectRefused(site.build([owned('sdk.json', 'new\n')]), /'src\/stainlex\/', a link/);
  });

  it('refuses an owned prefix whose parent resolves outside the site', async () => {
    await linkDirectory('src', site.outsidePath);

    await expectRefused(
      site.build([owned('sdk.json', 'new\n')]),
      /'src\/stainlex\/', which a link takes outside/,
    );
  });

  it('refuses an owned prefix whose parent is a dangling link', async () => {
    await linkDirectory('src', join(site.workDirectory, 'nowhere'));

    await expectRefused(
      site.build([owned('sdk.json', 'new\n')]),
      /'src\/stainlex\/', which a link takes outside/,
    );
  });

  it('writes under a parent that is linked inside the site', async () => {
    await mkdir(join(site.sitePath, 'app', 'src'), { recursive: true });
    await linkDirectory('src', join(site.sitePath, 'app', 'src'));

    await site.build([owned('sdk.json', 'new\n')]);

    expect(await site.read('app/src/stainlex/sdk.json')).toBe('new\n');
  });

  it('refuses a linked directory under the owned prefix', async () => {
    await site.plant('src/stainlex/index.ts', 'x\n');
    await linkDirectory('src/stainlex/lib', site.outsidePath);

    await expectRefused(
      site.build([owned('index.ts', 'x\n'), owned('lib/sdk.json', 'new\n')]),
      /'src\/stainlex\/lib', a link/,
    );
  });

  it.skipIf(isWindows)('refuses a linked file under the owned prefix', async () => {
    await mkdir(site.resolve('src/stainlex'), { recursive: true });
    await symlink(join(site.outsidePath, 'sdk.json'), site.resolve('src/stainlex/sdk.json'));

    await expectRefused(
      site.build([owned('sdk.json', 'new\n')]),
      /'src\/stainlex\/sdk\.json', a link/,
    );
  });

  it('refuses a link that appeared between prepare and commit', async () => {
    const prepared = await site.prepare([owned('sdk.json', 'new\n')]);
    await linkDirectory('src/stainlex', site.outsidePath);

    await expectRefused(site.writer.commit(prepared), /'src\/stainlex\/', a link/);
  });

  it('refuses a link that appears while the files are being written', async () => {
    await site.build([owned('a.ts', 'old\n'), owned('lib/sdk.json', 'old\n')]);
    const prepared = await site.prepare([owned('a.ts', 'new\n'), owned('lib/sdk.json', 'new\n')]);
    const writeFileInPlace = site.fileSystem.writeFile.bind(site.fileSystem);
    vi.spyOn(site.fileSystem, 'writeFile').mockImplementation(async (path, content) => {
      await writeFileInPlace(path, content);
      if (path === site.resolve('src/stainlex/a.ts')) {
        await rm(site.resolve('src/stainlex/lib'), { recursive: true });
        await linkDirectory('src/stainlex/lib', site.outsidePath);
      }
    });

    await expectRefused(site.writer.commit(prepared), /'src\/stainlex\/lib', a link/);
    expect(await site.read('src/stainlex/a.ts')).toBe('old\n');
  });

  it('keeps a scaffold path that is a dangling link', async () => {
    const missingPath = join(site.workDirectory, 'missing');
    await linkDirectory('astro.config.mjs', missingPath);

    const prepared = await site.build([astroConfig]);

    expect(prepared.keptScaffolds.map(({ file }) => file.path)).toEqual(['astro.config.mjs']);
    expect((await lstat(site.resolve('astro.config.mjs'))).isSymbolicLink()).toBe(true);
    await expect(lstat(missingPath)).rejects.toThrow(/ENOENT/);
  });

  it.skipIf(isWindows)('keeps a dangling scaffold link when a later write fails', async () => {
    const missingPath = join(site.workDirectory, 'missing.mjs');
    await mkdir(site.sitePath);
    await symlink(missingPath, site.resolve('astro.config.mjs'));
    vi.spyOn(site.fileSystem, 'createFile').mockRejectedValue(new Error('disk full'));

    await expect(site.build([astroConfig, owned('sdk.json', 'x\n')])).rejects.toThrow(/disk full/);

    expect((await lstat(site.resolve('astro.config.mjs'))).isSymbolicLink()).toBe(true);
    await expect(lstat(missingPath)).rejects.toThrow(/ENOENT/);
  });

  it('writes no scaffold file into a folder linked outside the site', async () => {
    await linkDirectory('src/content', site.outsidePath);

    const prepared = await site.build([
      {
        path: 'src/content/docs/index.mdx',
        content: 'start\n',
        scaffold: { presentWhenAnyOf: [] },
      },
    ]);

    expect(prepared.keptScaffolds.map(({ file }) => file.path)).toEqual([
      'src/content/docs/index.mdx',
    ]);
    expect(await readdir(site.outsidePath)).toEqual(['sdk.json']);
  });
});
