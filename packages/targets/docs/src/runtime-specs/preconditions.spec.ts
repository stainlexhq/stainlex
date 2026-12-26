import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { docsSiteDependencies } from '../constants/docs-site-dependencies.constant.js';
import { resolveDocsOptions } from '../../runtime/lib/options.js';
import {
  assertStarlightVersion,
  findGuideCollision,
  minimumStarlightVersion,
} from '../../runtime/lib/preconditions.js';

describe('resolveDocsOptions', () => {
  it('defaults to /api and a whole-site llms.txt', () => {
    expect(resolveDocsOptions({})).toEqual({ basePath: '/api', llmsTxt: true });
  });

  it('normalises the base path to a leading slash and none trailing', () => {
    expect(resolveDocsOptions({ basePath: 'reference/' }).basePath).toBe('/reference');
  });
});

describe('resolveDocsOptions refuses a base path that cannot hold the reference', () => {
  it.each(['', '/', '//', 'a b', '/api?x', '/a#b', '/../x', '/a/./b', '/a//b', 'a\\b'])(
    '%j',
    (basePath) => {
      expect(() => resolveDocsOptions({ basePath })).toThrow('Docs/InvalidBasePath');
    },
  );

  it('accepts a nested path', () => {
    expect(resolveDocsOptions({ basePath: '/reference/rest/' }).basePath).toBe('/reference/rest');
  });
});

describe('assertStarlightVersion', () => {
  it('names the same minimum the docs site pins', () => {
    expect(minimumStarlightVersion).toBe(docsSiteDependencies.starlight);
  });

  it('accepts the minimum and anything newer', () => {
    expect(() => assertStarlightVersion(minimumStarlightVersion)).not.toThrow();
    expect(() => assertStarlightVersion('0.44.0')).not.toThrow();
    expect(() => assertStarlightVersion('1.0.0')).not.toThrow();
  });

  it('refuses an older Starlight, with the install command', () => {
    expect(() => assertStarlightVersion('0.42.9')).toThrow(
      `npm install @astrojs/starlight@${docsSiteDependencies.starlight}`,
    );
  });
});

describe('findGuideCollision', () => {
  it('finds a guide under the base path and ignores other files', () => {
    const srcDir = mkdtempSync(join(tmpdir(), 'stainlex-collision-'));
    try {
      mkdirSync(join(srcDir, 'content/docs/api/nested'), { recursive: true });
      writeFileSync(join(srcDir, 'content/docs/api/nested/notes.txt'), 'x');
      expect(findGuideCollision(srcDir, '/api')).toBeUndefined();
      writeFileSync(join(srcDir, 'content/docs/api/nested/page.mdx'), 'x');
      expect(findGuideCollision(srcDir, '/api')).toBe(
        join(srcDir, 'content/docs/api/nested/page.mdx'),
      );
      expect(findGuideCollision(srcDir, '/reference')).toBeUndefined();
    } finally {
      rmSync(srcDir, { recursive: true, force: true });
    }
  });

  it.each(['.md', '.mdx', '.mdoc'])(
    'finds a guide with the address of the reference itself: api%s',
    (extension) => {
      const srcDir = mkdtempSync(join(tmpdir(), 'stainlex-collision-'));
      try {
        const guides = join(srcDir, 'content/docs');
        mkdirSync(join(guides, 'reference'), { recursive: true });
        writeFileSync(join(guides, `api${extension}`), 'x');
        writeFileSync(join(guides, 'reference', `rest${extension}`), 'x');
        writeFileSync(join(guides, 'api-keys.md'), 'x');

        expect(findGuideCollision(srcDir, '/api')).toBe(join(guides, `api${extension}`));
        expect(findGuideCollision(srcDir, '/reference/rest')).toBe(
          join(guides, 'reference', `rest${extension}`),
        );
        expect(findGuideCollision(srcDir, '/other')).toBeUndefined();
      } finally {
        rmSync(srcDir, { recursive: true, force: true });
      }
    },
  );
});
