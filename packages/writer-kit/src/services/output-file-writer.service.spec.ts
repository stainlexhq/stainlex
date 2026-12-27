import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OutputPathNotOwnedException } from '../exceptions/output-path-not-owned.exception.js';
import { OutputWriteFailedException } from '../exceptions/output-write-failed.exception.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IRandom } from '../ports/random.port.js';
import { NodeFileSystem } from './node.file-system.js';
import { OutputFileWriterService } from './output-file-writer.service.js';

const fixedRandom: IRandom = { nextFloat: (): number => 0.5 };
const zeroRandom: IRandom = { nextFloat: (): number => 0 };

describe('OutputFileWriterService', () => {
  let workDirectory: string;
  let outputPath: string;
  let fileSystem: NodeFileSystem;
  let writer: OutputFileWriterService;

  beforeEach(async () => {
    workDirectory = await mkdtemp(join(tmpdir(), 'stainlex-writer-kit-'));
    outputPath = join(workDirectory, 'sdk');
    fileSystem = new NodeFileSystem();
    writer = new OutputFileWriterService(fileSystem, fixedRandom);
  });

  afterEach(async () => {
    await rm(workDirectory, { recursive: true, force: true });
  });

  /** Everything beside the output path, which must be nothing but the output path itself. */
  async function listSiblings(): Promise<string[]> {
    return readdir(workDirectory);
  }

  function file(path: string, content = 'x\n'): IOutputFile {
    return { path, content };
  }

  it('normalises CRLF to LF and ensures one trailing newline', async () => {
    await writer.writeAtomically(outputPath, [
      file('crlf.ts', 'a\r\nb\r\n'),
      file('bare.ts', 'a\nb'),
      file('many.ts', 'a\n\n\n'),
      file('lone-cr.ts', 'a\rb\rc\r'),
      file('mixed.ts', 'a\r\nb\rc'),
      file('empty.ts', ''),
    ]);

    expect(await readFile(join(outputPath, 'crlf.ts'), 'utf8')).toBe('a\nb\n');
    expect(await readFile(join(outputPath, 'bare.ts'), 'utf8')).toBe('a\nb\n');
    expect(await readFile(join(outputPath, 'many.ts'), 'utf8')).toBe('a\n\n\n');
    expect(await readFile(join(outputPath, 'lone-cr.ts'), 'utf8')).toBe('a\nb\nc\n');
    expect(await readFile(join(outputPath, 'mixed.ts'), 'utf8')).toBe('a\nb\nc\n');
    expect(await readFile(join(outputPath, 'empty.ts'), 'utf8')).toBe('');
  });

  it('writes a verbatim file byte for byte, line endings and last line included', async () => {
    const content = '\uFEFFa: 1\r\nb: "x"\r\n\r\nc: 2';

    await writer.writeAtomically(outputPath, [
      { ...file('openapi.yml', content), isVerbatim: true },
    ]);

    expect(await readFile(join(outputPath, 'openapi.yml'))).toEqual(Buffer.from(content, 'utf8'));
  });

  it('writes nested files, creating their directories', async () => {
    await writer.writeAtomically(outputPath, [file('src/resources/users.ts', 'u\n')]);

    expect(await readFile(join(outputPath, 'src', 'resources', 'users.ts'), 'utf8')).toBe('u\n');
  });

  it('writes files in path order regardless of input order', async () => {
    const written: string[] = [];
    const original = fileSystem.writeFile.bind(fileSystem);
    vi.spyOn(fileSystem, 'writeFile').mockImplementation(async (path, content) => {
      written.push(path);
      await original(path, content);
    });

    await writer.writeAtomically(outputPath, [
      file('b.ts'),
      file('src/a.ts'),
      file('B.ts'),
      file('a.ts'),
    ]);

    const relativePaths = written.map((path) =>
      path.split(/\.stainlex-tmp-\w+[\\/]/)[1]?.replaceAll('\\', '/'),
    );
    expect(relativePaths).toEqual(['B.ts', 'a.ts', 'b.ts', 'src/a.ts']);
  });

  it('replaces the previous output and leaves no temporary directory behind', async () => {
    await mkdir(outputPath);
    await writeFile(join(outputPath, 'a.ts'), 'old');

    await writer.writeAtomically(outputPath, [file('a.ts', 'new\n')]);

    expect(await readdir(outputPath)).toEqual(['a.ts']);
    expect(await readFile(join(outputPath, 'a.ts'), 'utf8')).toBe('new\n');
    expect(await listSiblings()).toEqual(['sdk']);
  });

  it('an unchanged rebuild into a directory a build wrote goes ahead', async () => {
    const files = [file('package.json'), file('src/index.ts'), file('src/core/error.ts')];
    await writer.writeAtomically(outputPath, files);

    await expect(writer.writeAtomically(outputPath, files)).resolves.toBeUndefined();

    expect(await fileSystem.listEntries(outputPath)).toHaveLength(5);
    expect(await listSiblings()).toEqual(['sdk']);
  });

  it('goes ahead over what the scripts of the target left, and removes it (R-L)', async () => {
    const files = [file('go.mod'), file('src/index.ts')];
    await writer.writeAtomically(outputPath, files);
    await writeFile(join(outputPath, 'petstore'), 'a program');
    await mkdir(join(outputPath, 'src', 'node_modules', 'zod'), { recursive: true });

    await expect(writer.prepare(outputPath, files)).rejects.toThrow(/holds 'petstore'/);
    await writer.commit(
      await writer.prepare(outputPath, files, null, ['/petstore', 'node_modules/']),
    );

    expect((await fileSystem.listEntries(outputPath)).map(({ path }) => path)).toEqual([
      'go.mod',
      'src',
      'src/index.ts',
    ]);
  });

  it('carries a lock file over byte for byte, unless the build writes it (R90)', async () => {
    const files = [file('package.json'), file('uv.lock', 'built\n')];
    const patterns = ['/yarn.lock', '/packages/mcp-server/yarn.lock', '/uv.lock', 'node_modules/'];
    const lockBytes = Buffer.from([0x61, 0x0d, 0x0a, 0xff, 0x62]);
    await writer.writeAtomically(outputPath, files);
    await mkdir(join(outputPath, 'packages', 'mcp-server'), { recursive: true });
    await mkdir(join(outputPath, 'node_modules', 'zod'), { recursive: true });
    await writeFile(join(outputPath, 'yarn.lock'), lockBytes);
    await writeFile(join(outputPath, 'packages', 'mcp-server', 'yarn.lock'), lockBytes);
    await writeFile(join(outputPath, 'node_modules', 'zod', 'yarn.lock'), lockBytes);
    await writeFile(join(outputPath, 'uv.lock'), 'resolved');

    await writer.commit(await writer.prepare(outputPath, files, null, patterns));

    expect((await fileSystem.listEntries(outputPath)).map(({ path }) => path)).toEqual([
      'package.json',
      'packages',
      'packages/mcp-server',
      'packages/mcp-server/yarn.lock',
      'uv.lock',
      'yarn.lock',
    ]);
    expect(await readFile(join(outputPath, 'yarn.lock'))).toEqual(lockBytes);
    expect(await readFile(join(outputPath, 'packages', 'mcp-server', 'yarn.lock'))).toEqual(
      lockBytes,
    );
    expect(await readFile(join(outputPath, 'uv.lock'), 'utf8')).toBe('built\n');
  });

  it.each([
    ['man/guide.md', /holds 'man\/guide\.md'/],
    ['petstore/custom.go', /holds 'petstore'/],
  ])('refuses %s beside what the scripts write, and keeps it (R90)', async (path, message) => {
    const files = [file('go.mod')];
    const patterns = ['/petstore', '/man/man1/petstore.1'];
    await writer.writeAtomically(outputPath, files);
    await mkdir(join(outputPath, path, '..'), { recursive: true });
    await writeFile(join(outputPath, path), 'mine');

    await expect(writer.prepare(outputPath, files, null, patterns)).rejects.toThrow(message);

    expect(await readFile(join(outputPath, path), 'utf8')).toBe('mine');
  });

  // An earlier build may have written it, such as the `.dockerignore` of a Docker image that is left out now (R94).
  it('says what to do about a file an earlier build may have written', async () => {
    await mkdir(outputPath, { recursive: true });
    await writeFile(join(outputPath, '.dockerignore'), '*');

    await expect(writer.writeAtomically(outputPath, [file('src/index.ts')])).rejects.toThrow(
      /holds '\.dockerignore', which this build does not write\. .*Delete what an earlier build of stainlex wrote, .*and build again\./,
    );
  });

  it('names every such file at once, and a folder that is all foreign once (N-5)', async () => {
    const files = [file('src/index.ts')];
    await writer.writeAtomically(outputPath, files);
    await mkdir(join(outputPath, 'packages/mcp-server/src'), { recursive: true });
    await writeFile(join(outputPath, 'packages/mcp-server/src/index.ts'), '');
    await writeFile(join(outputPath, 'packages-old.md'), '');
    await writeFile(join(outputPath, 'src/custom.ts'), 'mine');

    await expect(writer.writeAtomically(outputPath, files)).rejects.toThrow(
      "holds 'packages', 'packages-old.md', 'src/custom.ts', which this build does not write. ",
    );
  });

  it.each([
    ['a .git directory', '.git/HEAD', /holds '\.git', a Git repository/],
    ['a .git file (a worktree)', '.git', /holds '\.git', a Git repository/],
    ['a hand-written file', 'src/custom.ts', /holds 'src\/custom\.ts', which this build does not/],
    ['a directory the build does not write', 'docs/', /holds 'docs', which this build does not/],
  ])(
    'refuses an output path holding %s, writing nothing (exit 2)',
    async (_label, planted, message) => {
      await mkdir(join(outputPath, 'src'), { recursive: true });
      await writeFile(join(outputPath, 'src', 'index.ts'), 'old');
      const plantedPath = join(outputPath, ...planted.split('/'));
      if (planted.endsWith('/')) {
        await mkdir(plantedPath);
      } else {
        await mkdir(join(plantedPath, '..'), { recursive: true });
        await writeFile(plantedPath, 'mine');
      }

      const failure = writer.writeAtomically(outputPath, [file('src/index.ts')]);

      await expect(failure).rejects.toBeInstanceOf(OutputPathNotOwnedException);
      await expect(failure).rejects.toMatchObject({ code: 'outputPathNotOwned', exitCode: 2 });
      await expect(failure).rejects.toThrow(message);
      await expect(failure).rejects.toThrow(/empty or new directory/);
      expect(await readFile(join(outputPath, 'src', 'index.ts'), 'utf8')).toBe('old');
      expect(await listSiblings()).toEqual(['sdk']);
    },
  );

  it('refuses an output path that is a file', async () => {
    await writeFile(outputPath, 'not a directory');

    await expect(writer.writeAtomically(outputPath, [file('a.ts')])).rejects.toBeInstanceOf(
      OutputPathNotOwnedException,
    );

    expect(await readFile(outputPath, 'utf8')).toBe('not a directory');
    expect(await listSiblings()).toEqual(['sdk']);
  });

  it('a failing write leaves the previous output_path untouched', async () => {
    await mkdir(outputPath);
    await writeFile(join(outputPath, 'a.ts'), 'old');
    const original = fileSystem.writeFile.bind(fileSystem);
    let writes = 0;
    vi.spyOn(fileSystem, 'writeFile').mockImplementation(async (path, content) => {
      writes += 1;
      if (writes === 3) {
        throw new Error('disk full');
      }
      await original(path, content);
    });

    const failure = writer.writeAtomically(outputPath, [file('a.ts'), file('b.ts'), file('c.ts')]);

    await expect(failure).rejects.toBeInstanceOf(OutputWriteFailedException);
    await expect(failure).rejects.toThrow('disk full');
    expect(await readdir(outputPath)).toEqual(['a.ts']);
    expect(await readFile(join(outputPath, 'a.ts'), 'utf8')).toBe('old');
    expect(await listSiblings()).toEqual(['sdk']);
  });

  it('puts the previous output back when the swap itself fails', async () => {
    await mkdir(outputPath);
    await writeFile(join(outputPath, 'a.ts'), 'old');
    const original = fileSystem.rename.bind(fileSystem);
    vi.spyOn(fileSystem, 'rename').mockImplementation(async (from, to) => {
      if (from.includes('.stainlex-tmp-')) {
        throw new Error('rename refused');
      }
      await original(from, to);
    });

    await expect(writer.writeAtomically(outputPath, [file('a.ts')])).rejects.toBeInstanceOf(
      OutputWriteFailedException,
    );

    expect(await readdir(outputPath)).toEqual(['a.ts']);
    expect(await listSiblings()).toEqual(['sdk']);
  });

  it('reports success when only the post-commit backup delete fails', async () => {
    await mkdir(outputPath);
    await writeFile(join(outputPath, 'a.ts'), 'old');
    const original = fileSystem.remove.bind(fileSystem);
    vi.spyOn(fileSystem, 'remove').mockImplementation(async (path) => {
      if (path.includes('.stainlex-old-')) {
        throw new Error('backup is locked');
      }
      await original(path);
    });

    await expect(
      writer.writeAtomically(outputPath, [file('a.ts', 'n\n')]),
    ).resolves.toBeUndefined();

    expect(await readdir(outputPath)).toEqual(['a.ts']);
    expect(await readFile(join(outputPath, 'a.ts'), 'utf8')).toBe('n\n');
  });

  it('keeps the original failure when deleting the temporary directory also fails', async () => {
    vi.spyOn(fileSystem, 'writeFile').mockImplementation(() =>
      Promise.reject(new Error('disk full')),
    );
    vi.spyOn(fileSystem, 'remove').mockImplementation(() =>
      Promise.reject(new Error('cleanup refused')),
    );

    const failure = writer.writeAtomically(outputPath, [file('a.ts')]);

    await expect(failure).rejects.toBeInstanceOf(OutputWriteFailedException);
    await expect(failure).rejects.toThrow(/disk full.*\.stainlex-tmp-.*cleanup refused/);
  });

  it('names the backup path when the previous output cannot be put back', async () => {
    await mkdir(outputPath);
    await writeFile(join(outputPath, 'a.ts'), 'old');
    const original = fileSystem.rename.bind(fileSystem);
    vi.spyOn(fileSystem, 'rename').mockImplementation(async (from, to) => {
      if (from.includes('.stainlex-tmp-')) {
        throw new Error('rename refused');
      }
      if (from.includes('.stainlex-old-')) {
        throw new Error('restore refused');
      }
      await original(from, to);
    });

    const failure = writer.writeAtomically(outputPath, [file('a.ts')]);

    await expect(failure).rejects.toBeInstanceOf(OutputWriteFailedException);
    await expect(failure).rejects.toThrow(/rename refused.*restore refused.*\.stainlex-old-/);
    const backups = (await listSiblings()).filter((name) => name.startsWith('sdk.stainlex-old-'));
    expect(backups).toHaveLength(1);
  });

  it('refuses a leftover temporary directory and never deletes or merges into it', async () => {
    const leftoverPath = `${outputPath}.stainlex-tmp-00000000`;
    await mkdir(outputPath);
    await writeFile(join(outputPath, 'a.ts'), 'old');
    await mkdir(leftoverPath);
    await writeFile(join(leftoverPath, 'stale.txt'), 'stale');
    const collidingWriter = new OutputFileWriterService(fileSystem, zeroRandom);

    const failure = collidingWriter.writeAtomically(outputPath, [file('a.ts')]);

    await expect(failure).rejects.toBeInstanceOf(OutputWriteFailedException);
    await expect(failure).rejects.toThrow(leftoverPath);
    expect(await readdir(leftoverPath)).toEqual(['stale.txt']);
    expect(await readdir(outputPath)).toEqual(['a.ts']);
  });

  it('exposes a stable code and exit 1 on failure', async () => {
    const failure = await writer
      .writeAtomically(outputPath, [file('/etc/passwd')])
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(OutputWriteFailedException);
    expect(failure).toMatchObject({ code: 'outputWriteFailed', exitCode: 1 });
  });

  it.each([
    ['an absolute POSIX path', '/etc/passwd'],
    ['a Windows drive path', 'C:/Windows/x.ts'],
    ['a Windows backslash path', 'src\\x.ts'],
    ['a parent traversal', '../escape.ts'],
    ['a nested parent traversal', 'src/../../escape.ts'],
    ['an empty path', ''],
    ['the output root itself', '.'],
  ])('rejects %s and writes nothing', async (_label, path) => {
    await mkdir(outputPath);
    await writeFile(join(outputPath, 'a.ts'), 'old');

    await expect(
      writer.writeAtomically(outputPath, [file('a.ts'), file(path)]),
    ).rejects.toBeInstanceOf(OutputWriteFailedException);

    expect(await readdir(outputPath)).toEqual(['a.ts']);
    expect(await listSiblings()).toEqual(['sdk']);
  });

  it('rejects two files that resolve to the same path', async () => {
    await expect(
      writer.writeAtomically(outputPath, [file('a/b.ts'), file('a/./b.ts')]),
    ).rejects.toBeInstanceOf(OutputWriteFailedException);

    expect(await listSiblings()).toEqual([]);
  });

  describe('prepare, then commit or discard', () => {
    it('prepare writes only the temporary sibling and leaves the output path as it was', async () => {
      await mkdir(outputPath);
      await writeFile(join(outputPath, 'a.ts'), 'old');

      const prepared = await writer.prepare(outputPath, [file('src/a.ts', 'a\n'), file('a.ts')]);

      expect(prepared.temporaryPath).toMatch(/sdk\.stainlex-tmp-\w+$/);
      expect(await readFile(join(prepared.temporaryPath, 'src', 'a.ts'), 'utf8')).toBe('a\n');
      expect(await readdir(outputPath)).toEqual(['a.ts']);
    });

    it('discard deletes the prepared files and leaves the previous output untouched', async () => {
      await mkdir(outputPath);
      await writeFile(join(outputPath, 'a.ts'), 'old');
      const prepared = await writer.prepare(outputPath, [file('a.ts')]);

      await writer.discard(prepared);

      expect(await readdir(outputPath)).toEqual(['a.ts']);
      expect(await readFile(join(outputPath, 'a.ts'), 'utf8')).toBe('old');
      expect(await listSiblings()).toEqual(['sdk']);
    });

    it('discard names the temporary directory when it cannot be deleted', async () => {
      const prepared = await writer.prepare(outputPath, [file('a.ts')]);
      vi.spyOn(fileSystem, 'remove').mockImplementation(() => Promise.reject(new Error('locked')));

      const failure = writer.discard(prepared);

      await expect(failure).rejects.toBeInstanceOf(OutputWriteFailedException);
      await expect(failure).rejects.toThrow(/\.stainlex-tmp-.*locked/);
    });

    it('commit refuses a file that appeared in the output path since prepare', async () => {
      await mkdir(outputPath);
      const prepared = await writer.prepare(outputPath, [file('a.ts')]);
      await writeFile(join(outputPath, 'custom.ts'), 'mine');

      await expect(writer.commit(prepared)).rejects.toBeInstanceOf(OutputPathNotOwnedException);

      expect(await readdir(outputPath)).toEqual(['custom.ts']);
      expect(await listSiblings()).toEqual(['sdk']);
    });

    it('commit keeps only the prepared files, whatever a check left behind', async () => {
      const prepared = await writer.prepare(outputPath, [
        file('package.json'),
        file('src/index.ts'),
      ]);
      await writeFile(join(prepared.temporaryPath, 'tsconfig.tsbuildinfo'), '{}');
      await writeFile(join(prepared.temporaryPath, '.prism.log'), 'log');
      await writeFile(join(prepared.temporaryPath, 'src', 'index.js'), 'compiled');
      await mkdir(join(prepared.temporaryPath, 'coverage', 'lcov'), { recursive: true });
      await writeFile(join(prepared.temporaryPath, 'coverage', 'lcov', 'x.info'), 'x');
      await mkdir(join(prepared.temporaryPath, 'empty-cache'));

      await writer.commit(prepared);

      expect(await fileSystem.listEntries(outputPath)).toEqual([
        { path: 'package.json', isDirectory: false, isLink: false },
        { path: 'src', isDirectory: true, isLink: false },
        { path: 'src/index.ts', isDirectory: false, isLink: false },
      ]);
      expect(await listSiblings()).toEqual(['sdk']);
    });
  });

  describe('executable files', () => {
    it('makes only the files flagged executable, by their output path', async () => {
      const makeExecutable = vi.spyOn(fileSystem, 'makeExecutable');

      await writer.writeAtomically(outputPath, [
        { path: 'scripts/run', content: 'x\n', isExecutable: true },
        file('scripts/plain'),
        { path: 'scripts/off', content: 'x\n', isExecutable: false },
      ]);

      expect(makeExecutable).toHaveBeenCalledTimes(1);
      expect(makeExecutable.mock.calls[0]?.[0]).toMatch(/scripts[/\\]run$/);
    });

    it.skipIf(process.platform === 'win32')(
      'keeps the mode through the swap into the output path',
      async () => {
        await writer.writeAtomically(outputPath, [
          { path: 'scripts/run', content: 'x\n', isExecutable: true },
          file('scripts/plain'),
        ]);

        expect((await stat(join(outputPath, 'scripts', 'run'))).mode & 0o777).toBe(0o755);
        expect((await stat(join(outputPath, 'scripts', 'plain'))).mode & 0o111).toBe(0);
      },
    );

    it('does not change the committed file set or bytes of an unflagged file', async () => {
      const prepared = await writer.prepare(outputPath, [file('a.ts'), file('b.ts')]);

      expect(prepared.files).toEqual([file('a.ts'), file('b.ts')]);
      expect(prepared.files.every((written) => !('isExecutable' in written))).toBe(true);
      await writer.discard(prepared);
    });

    it('carries the flag onto the prepared files', async () => {
      const prepared = await writer.prepare(outputPath, [
        { path: 'run', content: 'x\n', isExecutable: true },
      ]);

      expect(prepared.files).toEqual([{ path: 'run', content: 'x\n', isExecutable: true }]);
      await writer.discard(prepared);
    });
  });
});
