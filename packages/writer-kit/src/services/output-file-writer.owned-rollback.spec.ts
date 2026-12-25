import { chmod, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import { OutputWriteFailedException } from '../exceptions/output-write-failed.exception.js';
import { owned, OwnedSiteFixture, recordPath } from './owned-site.spec-support.js';

/** Reads the message of a build that must fail. */
async function readFailure(failure: Promise<unknown>): Promise<string> {
  const error: unknown = await failure.then(
    () => null,
    (reason: unknown) => reason,
  );
  expect(error).toBeInstanceOf(OutputWriteFailedException);
  return error instanceof Error ? error.message : '';
}

/** What a failed sync leaves behind (M20 task 1542 fix round 1): every file it could put back. */
describe('OutputFileWriterService rolls back a failed owned sync', () => {
  let site: OwnedSiteFixture;

  beforeEach(async () => {
    site = await OwnedSiteFixture.create();
    await site.build([
      owned('a.ts', 'old a\n'),
      owned('b.ts', 'old b\n'),
      owned('c.ts', 'old c\n'),
    ]);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await site.dispose();
  });

  const newFiles = [owned('a.ts', 'new a\n'), owned('b.ts', 'new b\n'), owned('c.ts', 'new c\n')];

  it('puts the earlier files back when an existing file cannot be written', async () => {
    const readOnlyPath = site.resolve('src/stainlex/b.ts');
    await chmod(readOnlyPath, 0o444);
    const prepared = await site.prepare(newFiles);

    const message = await readFailure(site.writer.commit(prepared));
    await chmod(readOnlyPath, 0o644);

    expect(await site.read('src/stainlex/a.ts')).toBe('old a\n');
    expect(await site.read('src/stainlex/b.ts')).toBe('old b\n');
    expect(await site.read('src/stainlex/c.ts')).toBe('old c\n');
    expect(message).toMatch(/EPERM|EACCES/);
    // Nothing differs from before, so nothing is reported as lost and no backup is kept.
    expect(message).not.toContain('could not be put back');
    expect(await site.fileSystem.exists(prepared.backupPath)).toBe(false);
  });

  it('puts back every other file when one restore fails, and keeps and names that backup', async () => {
    const prepared = await site.prepare(newFiles);
    const lockedPath = site.resolve('src/stainlex/b.ts');
    const backupFilePath = join(prepared.backupPath, 'src', 'stainlex', 'b.ts');
    const writeFileInPlace = site.fileSystem.writeFile.bind(site.fileSystem);
    vi.spyOn(site.fileSystem, 'writeFile').mockImplementation(async (path, content) => {
      if (path === site.resolve('src/stainlex/c.ts')) {
        throw new Error('disk full');
      }
      await writeFileInPlace(path, content);
    });
    const copyFile = site.fileSystem.copyFile.bind(site.fileSystem);
    vi.spyOn(site.fileSystem, 'copyFile').mockImplementation(async (from, to) => {
      if (to === lockedPath) {
        throw new Error('file is locked');
      }
      await copyFile(from, to);
    });

    const message = await readFailure(site.writer.commit(prepared));

    expect(await site.read('src/stainlex/a.ts')).toBe('old a\n');
    expect(await site.read('src/stainlex/b.ts')).toBe('new b\n');
    expect(await site.read('src/stainlex/c.ts')).toBe('old c\n');
    expect(message).toContain('disk full');
    expect(message).toContain(`'src/stainlex/b.ts' could not be put back (file is locked)`);
    expect(message).toContain(backupFilePath);
    expect(message).not.toContain(`'src/stainlex/a.ts'`);
    expect(await readFile(backupFilePath, 'utf8')).toBe('old b\n');
  });

  it('removes the folders a failed sync created', async () => {
    const prepared = await site.prepare([...newFiles, owned('lib/deep/d.ts', 'd\n')]);
    const createFile = site.fileSystem.createFile.bind(site.fileSystem);
    vi.spyOn(site.fileSystem, 'createFile').mockImplementation(async (path, content) => {
      await createFile(path, content);
      throw new Error('disk full');
    });

    await readFailure(site.writer.commit(prepared));

    expect(await site.holds('src/stainlex/lib')).toBe(false);
    expect(await site.read('src/stainlex/a.ts')).toBe('old a\n');
  });

  it('refuses a foreign file that appeared between prepare and commit, changing nothing', async () => {
    const prepared = await site.prepare(newFiles);
    await site.plant('src/stainlex/mine.ts', 'mine\n');

    const failure = site.writer.commit(prepared);

    await expect(failure).rejects.toBeInstanceOf(OutputPathNotOwnedException);
    await expect(failure).rejects.toThrow(/'src\/stainlex\/mine\.ts'/);
    expect(await site.read('src/stainlex/mine.ts')).toBe('mine\n');
    expect(await site.read('src/stainlex/a.ts')).toBe('old a\n');
    expect(await site.fileSystem.exists(prepared.temporaryPath)).toBe(false);
    expect(await site.fileSystem.exists(prepared.backupPath)).toBe(false);
  });

  it('never overwrites or deletes a file the user creates while the sync runs', async () => {
    const prepared = await site.prepare([
      ...newFiles,
      { path: 'tsconfig.json', content: '{}\n', scaffold: { presentWhenAnyOf: [] } },
    ]);
    const createFile = site.fileSystem.createFile.bind(site.fileSystem);
    vi.spyOn(site.fileSystem, 'createFile').mockImplementation(async (path, content) => {
      if (path === site.resolve('tsconfig.json')) {
        await site.plant('tsconfig.json', 'mine\n');
      }
      return createFile(path, content);
    });

    await site.writer.commit(prepared);

    expect(await site.read('tsconfig.json')).toBe('mine\n');
    expect(await site.read('src/stainlex/a.ts')).toBe('new a\n');
    expect(await site.read(recordPath)).toContain('a.ts');
  });
});
