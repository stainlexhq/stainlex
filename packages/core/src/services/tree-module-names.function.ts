import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

/**
 * Lists the top-level Python modules a tree holds, so vetting can tell an unresolved local import
 * from a third-party one (G2 round 2, fix round 1): each directory and `.py` or `.pyi` file at its
 * root and under `src/`, a src layout's import root.
 *
 * @param treeDirectory - the tree.
 * @returns the names without extension, sorted and each once.
 */
export async function listTreeModuleNames(treeDirectory: string): Promise<readonly string[]> {
  const roots = [treeDirectory, join(treeDirectory, 'src')];
  const entries = await Promise.all(
    roots.map((root) => readdir(root, { withFileTypes: true }).catch(() => [])),
  );
  const names = entries
    .flat()
    .filter((entry) => entry.isDirectory() || /\.pyi?$/u.test(entry.name))
    .map((entry) => entry.name.replace(/\.pyi?$/u, ''));
  return [...new Set(names)].sort();
}
