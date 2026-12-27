import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { ITreeErrorLine } from '../interfaces/i-tree-error-line.js';

/** The import path a go missing-package message names: what follows `providing package` or `provides package`. */
const goMissingPackagePattern = /\bprovid(?:es|ing) package ([^\s:;]+)/u;

/** go's missing `go.mod` hash, which names a required module, not the package that needed it. */
const goModFileSumMessage = 'missing go.sum entry for go.mod file';

/** The import path a Go import spec's line quotes, with or without a name before it. */
const goImportSpecPattern = /^\s*(?:import\s+)?(?:[\w.]+\s+)?"([^"]+)"/u;

/**
 * Reads the import path a go missing-package error is about: the package it names, else, for a
 * missing `go.mod` hash, which names a required module instead, the import spec on the line go
 * stopped at (G2), so a missing package of the tree's own module stays the code's error.
 *
 * @param error - the error, with its file and line.
 * @param treeDirectory - the tree the file is in.
 * @returns the import path, or `''` when the error names none and its line quotes none.
 */
export async function readGoImportPath(
  error: ITreeErrorLine,
  treeDirectory: string,
): Promise<string> {
  const [, namedPath] = goMissingPackagePattern.exec(error.text) ?? [];
  if (namedPath !== undefined || !error.text.includes(goModFileSumMessage)) {
    return namedPath ?? '';
  }
  const source = await readFile(join(treeDirectory, error.treePath), 'utf8').catch(() => '');
  const sourceLine = source.split('\n')[error.line - 1] ?? '';
  const [, importPath = ''] = goImportSpecPattern.exec(sourceLine) ?? [];
  return importPath;
}
