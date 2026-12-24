import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { workspaceFileNames } from '../constants/workspace-file-names.constant.js';
import { stainlessFileCatalogue } from '../constants/stainless-file-catalogue.constant.js';
import { toPosixPath } from '../constants/posix-path.constant.js';
import { StainlessFileScanService } from './stainless-file-scan.service.js';

const scanService = new StainlessFileScanService();
const temporaryRoots: string[] = [];

/** Builds a throwaway directory holding the given POSIX-named files; returns its root. */
function createTree(files: readonly string[]): string {
  const root = mkdtempSync(join(tmpdir(), 'stainlex-stainless-scan-'));
  temporaryRoots.push(root);
  for (const file of files) {
    const path = join(root, ...file.split('/'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, '');
  }
  return root;
}

/** The file named `relative` in `root`, spelled as the scan reports it. */
function posixIn(root: string, relative: string): string {
  return toPosixPath(join(root, ...relative.split('/')));
}

afterEach(() => {
  for (const root of temporaryRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('StainlessFileScanService', () => {
  it.each([
    ['stainless.yml', 'stainless.yml'],
    ['stainless/stainless.yml', 'stainless/stainless.yml'],
    ['openapi.stainless.yml', '*.stainless.yml'],
    ['.stainless/workspace.json', '.stainless/workspace.json'],
    ['stainless/workspace.json', 'stainless/workspace.json'],
    ['stainless-workspace.json', 'stainless-workspace.json'],
  ])('finds %s through the %s entry', (file, entryName) => {
    const root = createTree([file]);

    const found = scanService.findStainlessFiles(root);

    expect(found.map((item) => [item.path, item.entry.name])).toEqual([
      [posixIn(root, file), entryName],
    ]);
  });

  it('catalogues exactly the six names, each tested above', () => {
    expect(stainlessFileCatalogue.map((entry) => entry.name)).toEqual([
      'stainless.yml',
      'stainless/stainless.yml',
      '*.stainless.yml',
      '.stainless/workspace.json',
      'stainless/workspace.json',
      'stainless-workspace.json',
    ]);
  });

  it('catalogues every Stainless workspace file name the workspace-file reader still searches', () => {
    const stainlessWorkspaceNames = workspaceFileNames
      .map(toPosixPath)
      .filter((name) => !name.startsWith('.stainlex/'));
    const catalogueNames = stainlessFileCatalogue.map((entry) => entry.name);

    expect(stainlessWorkspaceNames.length).toBeGreaterThan(0);
    for (const name of stainlessWorkspaceNames) {
      expect(catalogueNames).toContain(name);
    }
  });

  it('finds nothing, without throwing, when the start directory is missing', () => {
    const root = createTree(['keep.txt']);

    expect(scanService.findStainlessFiles(join(root, 'missing'))).toEqual([]);
  });

  it('walks up for workspace files and not for configs', () => {
    const root = createTree([
      '.git/HEAD',
      'stainless.yml',
      '.stainless/workspace.json',
      'app/keep.txt',
    ]);
    const start = join(root, 'app');

    const found = scanService.findStainlessFiles(start);

    expect(found.map((item) => item.path)).toEqual([posixIn(root, '.stainless/workspace.json')]);
  });

  it('stops walking up after the first directory holding .git', () => {
    const root = createTree(['.stainless/workspace.json', 'repo/.git/HEAD', 'repo/app/keep.txt']);

    expect(scanService.findStainlessFiles(join(root, 'repo', 'app'))).toEqual([]);
  });

  it('returns the files sorted by path', () => {
    const root = createTree([
      'stainless.yml',
      'b.stainless.yml',
      'a.stainless.yml',
      'stainless-workspace.json',
    ]);

    const paths = scanService.findStainlessFiles(root).map((item) => item.path);

    expect(paths).toEqual([...paths].sort());
    expect(paths).toHaveLength(4);
  });

  it('finds nothing in a project with no Stainless file', () => {
    expect(scanService.findStainlessFiles(createTree(['stainlex.yml']))).toEqual([]);
  });
});
