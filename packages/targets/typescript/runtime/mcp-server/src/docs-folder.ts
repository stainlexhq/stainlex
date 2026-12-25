import { type Dirent } from 'node:fs';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';

/** A Markdown file: its path in the folder, with `/` between the parts, and its text. */
export interface MarkdownFile {
  path: string;
  content: string;
}

const megabyte = 1024 * 1024;

/** The largest file that is read, in megabytes. */
const fileLimit = 1;

/** The most that is read from the folder in total, in megabytes. */
const totalLimit = 20;

/**
 * Reads the `.md` and `.mdx` files of a folder and of the folders in it, always in the same order.
 *
 * What it reads can reach an AI model, so it never leaves the folder: a link is skipped wherever it points, and
 * each file's real path must be inside the folder. Whatever is skipped is named once on stderr, except the folders that
 * hold no documentation of their own: `node_modules`, and those whose name starts with a dot.
 *
 * @throws Error when the folder cannot be read.
 */
export async function readDocsFolder(directory: string): Promise<MarkdownFile[]> {
  let root: string;
  try {
    root = await realpath(directory);
    await readdir(root);
  } catch (error) {
    throw new Error(
      `--docs-dir: cannot read ${JSON.stringify(directory)}. Give the path of a folder this server can read.`,
      { cause: error },
    );
  }
  const files: MarkdownFile[] = [];
  let totalSize = 0;
  for await (const path of listMarkdownFiles(root, '')) {
    try {
      const realPath = await realpath(join(root, path));
      if (!realPath.startsWith(root.endsWith(sep) ? root : root + sep)) {
        reportSkipped(path, 'it is outside the folder');
        continue;
      }
      const { size } = await stat(realPath);
      if (size > fileLimit * megabyte) {
        reportSkipped(path, `it is larger than ${fileLimit} MB`);
        continue;
      }
      if (totalSize + size > totalLimit * megabyte) {
        reportSkipped(path, `and every file after it: the folder has more than ${totalLimit} MB of Markdown`);
        break;
      }
      files.push({ path, content: await readFile(realPath, 'utf8') });
      totalSize += size;
    } catch (error) {
      reportSkipped(path, `it cannot be read (${String(error)})`);
    }
  }
  return files;
}

/** Lists the Markdown files below a folder, by their paths from the root, and never follows a link. */
async function* listMarkdownFiles(root: string, folder: string): AsyncGenerator<string> {
  const entries = await readdir(join(root, folder), { withFileTypes: true });
  entries.sort((a, b) => compareNames(a, b));
  for (const entry of entries) {
    const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
    // Windows reports a junction as a link too.
    if (entry.isSymbolicLink()) {
      reportSkipped(path, 'it is a link');
    } else if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) {
        continue;
      }
      try {
        yield* listMarkdownFiles(root, path);
      } catch (error) {
        reportSkipped(path, `it cannot be read (${String(error)})`);
      }
    } else if (/\.mdx?$/iu.test(entry.name)) {
      if (entry.isFile()) {
        yield path;
      } else {
        reportSkipped(path, 'it is not a regular file');
      }
    }
  }
}

/** Orders names by their characters alone, so the order does not depend on the user's language. */
function compareNames(a: Dirent, b: Dirent): number {
  if (a.name === b.name) {
    return 0;
  }
  return a.name < b.name ? -1 : 1;
}

function reportSkipped(path: string, reason: string): void {
  // Quoted, so that a line break in a file name cannot pass for another message.
  console.error(`--docs-dir: skipped ${JSON.stringify(path)}, ${reason}.`);
}
