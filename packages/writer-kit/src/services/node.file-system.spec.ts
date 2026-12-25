import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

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
      { path: 'a.ts', isDirectory: false },
      { path: 'src', isDirectory: true },
      { path: 'src/core', isDirectory: true },
      { path: 'src/core/b.ts', isDirectory: false },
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
});
