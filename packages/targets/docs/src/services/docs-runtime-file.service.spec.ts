import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { DocsRuntimeFileService } from './docs-runtime-file.service.js';

/** The runtime is copied whole, so a new runtime file needs no change here (M20 task 1552). */
describe('DocsRuntimeFileService', () => {
  let runtimeDirectory = '';

  beforeEach(() => {
    runtimeDirectory = mkdtempSync(join(tmpdir(), 'stainlex-docs-runtime-files-'));
  });

  afterEach(() => {
    rmSync(runtimeDirectory, { recursive: true, force: true });
  });

  it('copies every runtime file byte for byte under src/stainlex, at any depth, in path order', () => {
    mkdirSync(join(runtimeDirectory, 'lib', 'deep'), { recursive: true });
    writeFileSync(join(runtimeDirectory, 'verify.mjs'), 'verify\n');
    writeFileSync(join(runtimeDirectory, 'index.ts'), "export const x = 'é';\n");
    writeFileSync(join(runtimeDirectory, 'lib', 'deep', 'page.astro'), '---\n---\n<p />\n');

    expect(new DocsRuntimeFileService(runtimeDirectory).listFiles()).toEqual([
      { path: 'src/stainlex/index.ts', content: "export const x = 'é';\n" },
      { path: 'src/stainlex/lib/deep/page.astro', content: '---\n---\n<p />\n' },
      { path: 'src/stainlex/verify.mjs', content: 'verify\n' },
    ]);
  });

  it('leaves out the placeholder that keeps the folder in Git', () => {
    writeFileSync(join(runtimeDirectory, '.gitkeep'), '');

    expect(new DocsRuntimeFileService(runtimeDirectory).listFiles()).toEqual([]);
  });
});
