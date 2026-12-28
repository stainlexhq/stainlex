import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { convertPageToMarkdown } from '../../runtime/lib/html-to-markdown.js';
import { docsSiteDependencies } from '../constants/docs-site-dependencies.constant.js';

/** Wraps page content the way a built Starlight page holds it. */
const page = (body: string, mainAttributes = 'data-pagefind-body'): string =>
  `<!doctype html><html><body><nav>Menu</nav><main ${mainAttributes}>${body}</main></body></html>`;

async function convert(body: string, mainAttributes?: string): Promise<string> {
  const markdown = await convertPageToMarkdown(page(body, mainAttributes));
  if (markdown === undefined) {
    throw new Error('the page was not converted');
  }
  return markdown;
}

describe('convertPageToMarkdown', () => {
  it('writes a table', async () => {
    const markdown = await convert(
      '<table><thead><tr><th>Name</th><th>Type</th></tr></thead><tbody><tr><td>id</td><td>string</td></tr></tbody></table>',
    );
    expect(markdown).toContain('| Name | Type   |');
    expect(markdown).toContain('| id   | string |');
  });

  it('writes struck-out text and a task list', async () => {
    const markdown = await convert(
      '<p>an <del>old</del> word</p><ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" disabled> todo</li><li class="task-list-item"><input type="checkbox" checked disabled> done</li></ul>',
    );
    expect(markdown).toContain('an ~~old~~ word');
    expect(markdown).toContain('- [ ] todo');
    expect(markdown).toContain('- [x] done');
  });

  it('keeps a footnote and its text', async () => {
    const markdown = await convert(
      '<p>Claim<sup><a href="#user-content-fn-1" id="user-content-fnref-1" data-footnote-ref>1</a></sup></p><section data-footnotes class="footnotes"><h2 class="sr-only" id="footnote-label">Footnotes</h2><ol><li id="user-content-fn-1"><p>The source <a href="#user-content-fnref-1" data-footnote-backref>↩</a></p></li></ol></section>',
    );
    expect(markdown).toContain('Claim');
    expect(markdown).toContain('The source');
  });

  it('nests lists', async () => {
    const markdown = await convert('<ul><li>one<ul><li>inner</li></ul></li><li>two</li></ul>');
    expect(markdown).toBe('- one\n  - inner\n- two\n');
  });

  it('keeps the text of raw HTML and of a component rendered to HTML', async () => {
    const markdown = await convert(
      '<details><summary>More</summary><p>Hidden text</p></details><div class="card sl-flex"><p class="title">Heads up</p><div class="body">Use a recent Node.</div></div>',
    );
    expect(markdown).toContain('More');
    expect(markdown).toContain('Hidden text');
    expect(markdown).toContain('Heads up');
    expect(markdown).toContain('Use a recent Node.');
    expect(markdown).not.toMatch(/<Card|^import /mu);
  });

  it('writes an Expressive Code block with its line breaks and language', async () => {
    const markdown = await convert(
      '<div class="expressive-code"><figure><pre data-language="bash"><code><div class="ec-line"><div class="code">npm install</div></div><div class="ec-line"><div class="code">npm test</div></div></code></pre><div class="copy"><button>Copy</button></div></figure></div>',
    );
    expect(markdown).toBe('```bash\nnpm install\nnpm test\n```\n');
  });

  it('leaves out heading anchors, hidden labels and the previous and next footer', async () => {
    const markdown = await convert(
      '<h2 id="x">Install<a class="sl-anchor-link" href="#x"><span class="sr-only">Section titled Install</span></a></h2><footer><nav class="pagination"><a href="/prev/">Previous</a></nav></footer>',
    );
    expect(markdown).toBe('## Install\n');
  });

  it('converts a page that opts out of search, which has no pagefind marker', async () => {
    const markdown = await convert('<h1>Hidden</h1>', 'data-pagefind-ignore');
    expect(markdown).toBe('# Hidden\n');
  });

  it('returns undefined for a page with no main content', async () => {
    expect(await convertPageToMarkdown('<html><body><p>none</p></body></html>')).toBeUndefined();
  });
});

describe('the guide conversion packages', () => {
  it('are the versions the docs package tests with and the site pins', () => {
    const manifest = JSON.parse(
      readFileSync(new URL('../../package.json', import.meta.url), 'utf8'),
    ) as { devDependencies: Record<string, string> };
    // The checker runs in this repository's own e2e, not in a user's site.
    const { '@astrojs/check': _checker, ...siteDependencies } = manifest.devDependencies;
    expect(siteDependencies).toEqual({
      astro: docsSiteDependencies.astro,
      '@astrojs/starlight': docsSiteDependencies.starlight,
      ...docsSiteDependencies.guideConversion,
      ...docsSiteDependencies.descriptionRendering,
    });
  });
});
