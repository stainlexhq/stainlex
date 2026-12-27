import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { writeGuideTwins } from '../../runtime/lib/guide-twins.js';

const page = (body: string): string =>
  `<html><body><header>Skip</header><main data-pagefind-body>${body}</main></body></html>`;

describe('writeGuideTwins', () => {
  let dist: string;
  const warnings: string[] = [];
  const warn = (message: string): void => {
    warnings.push(message);
  };
  const convert = (html: string): string | undefined => {
    const body = /<main data-pagefind-body>(.*)<\/main>/su.exec(html)?.[1];
    return body === undefined ? undefined : `converted(${body})`;
  };

  beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), 'stainlex-twins-'));
    warnings.length = 0;
  });
  afterEach(() => {
    rmSync(dist, { recursive: true, force: true });
  });

  function writeHtml(relative: string, html: string): void {
    mkdirSync(join(dist, relative, '..'), { recursive: true });
    writeFileSync(join(dist, relative), html);
  }

  it('writes both slug.md and slug/index.md, from the page body only', async () => {
    writeHtml('guides/setup/index.html', page('<h1>Setup</h1>'));
    await writeGuideTwins(dist, '/api', convert, warn);
    expect(readFileSync(join(dist, 'guides/setup.md'), 'utf8')).toBe('converted(<h1>Setup</h1>)\n');
    expect(readFileSync(join(dist, 'guides/setup/index.md'), 'utf8')).toBe(
      'converted(<h1>Setup</h1>)\n',
    );
  });

  it('writes the home page twin at index.md only', async () => {
    writeHtml('index.html', page('<h1>Home</h1>'));
    await writeGuideTwins(dist, '/api', convert, warn);
    expect(readdirSync(dist).sort()).toEqual(['index.html', 'index.md']);
  });

  it('keeps a twin another plugin already wrote', async () => {
    writeHtml('guides/setup/index.html', page('<h1>Setup</h1>'));
    writeFileSync(join(dist, 'guides/setup.md'), 'theirs\n');
    await writeGuideTwins(dist, '/api', convert, warn);
    expect(readFileSync(join(dist, 'guides/setup.md'), 'utf8')).toBe('theirs\n');
    expect(readFileSync(join(dist, 'guides/setup/index.md'), 'utf8')).toBe(
      'converted(<h1>Setup</h1>)\n',
    );
  });

  it('skips the reference, which has its own twins, and pages with no body', async () => {
    writeHtml('api/resources/pets/index.html', page('<h1>Pets</h1>'));
    writeHtml('404.html', '<html><body>none</body></html>');
    writeHtml('guides/plain/index.html', '<html><body><p>no marker</p></body></html>');
    await writeGuideTwins(dist, '/api', convert, warn);
    expect(readdirSync(join(dist, 'api/resources/pets'))).toEqual(['index.html']);
    expect(readdirSync(dist).includes('404.md')).toBe(false);
    expect(readdirSync(join(dist, 'guides/plain'))).toEqual(['index.html']);
  });

  it('warns with the path of a page it cannot convert, leaves its twin out and still writes the others', async () => {
    writeHtml('guides/broken/index.html', page('<h1>Broken</h1>'));
    writeHtml('guides/fine/index.html', page('<h1>Fine</h1>'));
    const failing = (html: string): string | undefined => {
      if (html.includes('Broken')) {
        throw new Error('Cannot handle unknown node `table`');
      }
      return convert(html);
    };
    await writeGuideTwins(dist, '/api', failing, warn);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('guides/broken/index.html');
    expect(warnings[0]).toContain('unknown node `table`');
    expect(readdirSync(join(dist, 'guides/broken'))).toEqual(['index.html']);
    expect(readFileSync(join(dist, 'guides/fine.md'), 'utf8')).toBe(
      `converted(<h1>Fine</h1>)
`,
    );
  });
});
