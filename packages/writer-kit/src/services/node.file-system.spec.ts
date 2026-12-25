import { mkdtemp, readFile, rm, stat, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { FileSystemEntryKind } from '../enums/file-system-entry-kind.enum.js';
import { NodeFileSystem } from './node.file-system.js';

describe('NodeFileSystem', () => {
  let workDirectory: string;
  const fileSystem = new NodeFileSystem();

  beforeEach(async () => {
    workDirectory = await mkdtemp(join(tmpdir(), 'stainlex-node-fs-'));
  });

  afterEach(async () => {
    await rm(workDirectory, { recursive: true, force: true });
  });

  it('creates nested directories, writes a file and reports it exists', async () => {
    const directory = join(workDirectory, 'a', 'b');
    await fileSystem.makeDirectory(directory);
    await fileSystem.writeFile(join(directory, 'f.txt'), 'hello');

    expect(await readFile(join(directory, 'f.txt'), 'utf8')).toBe('hello');
    expect(await fileSystem.exists(directory)).toBe(true);
  });

  it('renames a directory and removes a tree', async () => {
    await fileSystem.makeDirectory(join(workDirectory, 'from'));
    await fileSystem.rename(join(workDirectory, 'from'), join(workDirectory, 'to'));

    expect(await fileSystem.exists(join(workDirectory, 'from'))).toBe(false);
    expect(await fileSystem.exists(join(workDirectory, 'to'))).toBe(true);

    await fileSystem.remove(join(workDirectory, 'to'));
    expect(await fileSystem.exists(join(workDirectory, 'to'))).toBe(false);
  });

  it('removing a path that does not exist is not an error', async () => {
    await expect(fileSystem.remove(join(workDirectory, 'missing'))).resolves.toBeUndefined();
  });

  it('creates an exclusive directory only when nothing is there yet', async () => {
    const directory = join(workDirectory, 'exclusive');

    await fileSystem.createExclusiveDirectory(directory);

    await expect(fileSystem.createExclusiveDirectory(directory)).rejects.toThrow();
  });

  it('lists every entry below a directory as sorted POSIX relative paths', async () => {
    await fileSystem.makeDirectory(join(workDirectory, 'src', 'core'));
    await fileSystem.writeFile(join(workDirectory, 'src', 'core', 'b.ts'), 'b');
    await fileSystem.writeFile(join(workDirectory, 'a.ts'), 'a');

    expect(await fileSystem.listEntries(workDirectory)).toEqual([
      { path: 'a.ts', isDirectory: false, isLink: false },
      { path: 'src', isDirectory: true, isLink: false },
      { path: 'src/core', isDirectory: true, isLink: false },
      { path: 'src/core/b.ts', isDirectory: false, isLink: false },
    ]);
  });

  it.skipIf(process.platform === 'win32')(
    'makes a file executable and keeps its content',
    async () => {
      const path = join(workDirectory, 'run.sh');
      await fileSystem.writeFile(path, 'echo\n');

      await fileSystem.makeExecutable(path);

      expect((await stat(path)).mode & 0o777).toBe(0o755);
      expect(await readFile(path, 'utf8')).toBe('echo\n');
    },
  );

  it('makes a file executable without failing where chmod does nothing', async () => {
    const path = join(workDirectory, 'run.sh');
    await fileSystem.writeFile(path, 'echo\n');

    await expect(fileSystem.makeExecutable(path)).resolves.toBeUndefined();
  });

  it('reads a file, copies it, and creates a unique directory in the temp directory', async () => {
    const source = join(workDirectory, 'source.txt');
    await fileSystem.writeFile(source, 'bytes\n');
    await fileSystem.copyFile(source, join(workDirectory, 'copy.txt'));

    const first = await fileSystem.createTemporaryDirectory('stainlex-node-fs-test-');
    const second = await fileSystem.createTemporaryDirectory('stainlex-node-fs-test-');
    try {
      expect(await fileSystem.readFile(join(workDirectory, 'copy.txt'))).toBe('bytes\n');
      expect(first).not.toBe(second);
      expect(first.startsWith(join(tmpdir(), 'stainlex-node-fs-test-'))).toBe(true);
      expect((await stat(first)).isDirectory()).toBe(true);
    } finally {
      await Promise.all([first, second].map((path) => rm(path, { recursive: true, force: true })));
    }
  });

  it('tells a link, a directory and a file apart without following the link', async () => {
    const linkPath = join(workDirectory, 'link');
    await fileSystem.writeFile(join(workDirectory, 'file.txt'), 'x');
    await symlink(join(workDirectory, 'missing'), linkPath, 'junction');

    expect(await fileSystem.readEntryKind(linkPath)).toBe(FileSystemEntryKind.link);
    expect(await fileSystem.readEntryKind(workDirectory)).toBe(FileSystemEntryKind.directory);
    expect(await fileSystem.readEntryKind(join(workDirectory, 'file.txt'))).toBe(
      FileSystemEntryKind.file,
    );
    expect(await fileSystem.readEntryKind(join(workDirectory, 'none', 'deep'))).toBeNull();
    expect(await fileSystem.listEntries(workDirectory)).toContainEqual({
      path: 'link',
      isDirectory: false,
      isLink: true,
    });
    await expect(fileSystem.resolveRealPath(linkPath)).rejects.toThrow(/ENOENT/);
  });

  it('creates a file only where nothing is, and removes a directory only when it is empty', async () => {
    const path = join(workDirectory, 'new.txt');

    expect(await fileSystem.createFile(path, 'first')).toBe(true);
    expect(await fileSystem.createFile(path, 'second')).toBe(false);
    expect(await readFile(path, 'utf8')).toBe('first');
    await expect(fileSystem.removeEmptyDirectory(workDirectory)).rejects.toThrow();
    await rm(path);
    await fileSystem.removeEmptyDirectory(workDirectory);
    expect(await fileSystem.exists(workDirectory)).toBe(false);
  });
});
