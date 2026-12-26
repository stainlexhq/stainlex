import { linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { readDocsFolder } from '../../runtime/mcp-server/src/docs-folder.js';

/** The reader behind the generated MCP server's `--docs-dir` (F31, D194), run as the template it ships as. */
describe('the --docs-dir reader of the MCP server templates', () => {
  let scratch: string;
  let docs: string;
  let notices: string[];

  beforeEach(() => {
    scratch = mkdtempSync(join(tmpdir(), 'stainlex-docs-folder-'));
    docs = join(scratch, 'docs');
    mkdirSync(join(docs, 'topics'), { recursive: true });
    mkdirSync(join(scratch, 'docs-private'));
    writeFileSync(join(scratch, 'docs-private/key.md'), 'secret');
    notices = [];
    vi.spyOn(console, 'error').mockImplementation((notice: string) => {
      notices.push(notice);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    rmSync(scratch, { recursive: true, force: true });
  });

  /** Makes a link to a file, or returns false where Windows does not let this user make one. */
  function linkFile(target: string, path: string): boolean {
    try {
      symlinkSync(target, path, 'file');
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EPERM' && process.platform === 'win32') {
        return false;
      }
      throw error;
    }
  }

  it('reads the .md and .mdx files of the folder and its folders, in one order', async () => {
    writeFileSync(join(docs, 'topics/b.MD'), 'b');
    writeFileSync(join(docs, 'z.mdx'), 'z');
    writeFileSync(join(docs, 'a.md'), 'a');
    writeFileSync(join(docs, 'notes.txt'), 'no');
    writeFileSync(join(docs, 'readme.markdown'), 'no');

    expect(await readDocsFolder(docs)).toEqual([
      { path: 'a.md', content: 'a' },
      { path: 'topics/b.MD', content: 'b' },
      { path: 'z.mdx', content: 'z' },
    ]);
    expect(notices).toEqual([]);
  });

  it('leaves out packages and folders whose name starts with a dot', async () => {
    for (const folder of ['node_modules/pkg', 'topics/node_modules', '.git', 'topics/.obsidian']) {
      mkdirSync(join(docs, folder), { recursive: true });
      writeFileSync(join(docs, folder, 'README.md'), 'no');
    }
    writeFileSync(join(docs, '.notes.md'), 'yes');

    expect(await readDocsFolder(docs)).toEqual([{ path: '.notes.md', content: 'yes' }]);
    expect(notices).toEqual([]);
  });

  it('names the flag when the folder is missing or is a file', async () => {
    writeFileSync(join(scratch, 'page.md'), 'a');

    for (const name of ['gone', 'page.md']) {
      await expect(readDocsFolder(join(scratch, name))).rejects.toThrow(
        new RegExp(`^--docs-dir: cannot read ".*${name}"\\. Give the path of a folder`, 'u'),
      );
    }
  });

  it('skips a linked folder with one notice, inside or outside the folder', async () => {
    writeFileSync(join(docs, 'topics/a.md'), 'a');
    symlinkSync(join(scratch, 'docs-private'), join(docs, 'outside'), 'junction');
    symlinkSync(join(docs, 'topics'), join(docs, 'inside'), 'junction');
    symlinkSync(docs, join(docs, 'topics/loop.md'), 'junction');

    expect(await readDocsFolder(docs)).toEqual([{ path: 'topics/a.md', content: 'a' }]);
    expect(notices).toHaveLength(3);
    for (const [index, name] of ['inside', 'outside', 'topics/loop.md'].entries()) {
      expect(notices[index]).toContain(`"${name}"`);
      expect(notices[index]).toContain('link');
    }
  });

  it('skips a linked file with a notice', async (context) => {
    if (!linkFile(join(scratch, 'docs-private/key.md'), join(docs, 'alias.md'))) {
      context.skip('this Windows user may not make file links');
    }
    expect(await readDocsFolder(docs)).toEqual([]);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain('"alias.md"');
  });

  it('reads a folder that is itself given through a link', async () => {
    writeFileSync(join(docs, 'a.md'), 'a');
    symlinkSync(docs, join(scratch, 'alias'), 'junction');
    expect(await readDocsFolder(join(scratch, 'alias'))).toEqual([{ path: 'a.md', content: 'a' }]);
    expect(notices).toEqual([]);
  });

  it('looks inside a folder named like a file', async () => {
    mkdirSync(join(docs, 'x.md'));
    writeFileSync(join(docs, 'x.md/inner.md'), 'inner');
    expect(await readDocsFolder(docs)).toEqual([{ path: 'x.md/inner.md', content: 'inner' }]);
  });

  it('skips a file over 1 MB with a notice, and keeps the others', async () => {
    writeFileSync(join(docs, 'big.md'), 'x'.repeat(1024 * 1024 + 1));
    writeFileSync(join(docs, 'exact.md'), 'x'.repeat(1024 * 1024));
    expect((await readDocsFolder(docs)).map(({ path }) => path)).toEqual(['exact.md']);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain('"big.md"');
    expect(notices[0]).toContain('1 MB');
  });

  it('stops at 20 MB in total, and says so once', async () => {
    const megabyte = 'x'.repeat(1024 * 1024);
    writeFileSync(join(docs, 'f00.md'), megabyte);
    for (let index = 1; index < 23; index += 1) {
      linkSync(join(docs, 'f00.md'), join(docs, `f${String(index).padStart(2, '0')}.md`));
    }
    expect(await readDocsFolder(docs)).toHaveLength(20);
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain('20 MB');
    expect(notices[0]).toContain('"f20.md"');
  });

  it('fails when the folder is missing', async () => {
    await expect(readDocsFolder(join(scratch, 'missing'))).rejects.toThrow('missing');
  });
});
