import { describe, expect, it } from 'vitest';

import { findBrokenLinks, type IBuiltSite } from '../e2e/docs-link-check.ts';

/** A site of one page and one Markdown file, which holds `text`. */
const toSite = (text: string): IBuiltSite => ({
  files: new Set(['found.md', 'guide.md']),
  pages: new Map(),
  markdown: new Map([['guide.md', text]]),
});

describe('findBrokenLinks', () => {
  it.each([
    ['an inline link', '[a](/docs/TARGET)'],
    ['a reference link', 'See [a][r].\n\n[r]: /docs/TARGET "A title"'],
    ['a reference link in angle brackets', 'See [a][r].\n\n[r]: </docs/TARGET>'],
    ['a raw HTML link', 'See <a class="b" href="/docs/TARGET">a</a>.'],
  ])('reads %s of a Markdown file', (_form, text) => {
    const find = (target: string): string[] =>
      findBrokenLinks(toSite(text.replace('TARGET', target)), '/docs', new Set());

    expect(find('found.md')).toEqual([]);
    expect(find('gone.md')).toEqual(['/docs/gone.md in guide.md (1 files)']);
  });

  it('reads none in a code block', () => {
    const text = '```\n[r]: /docs/gone.md\n<a href="/docs/gone.md">a</a>\n```\n';

    expect(findBrokenLinks(toSite(text), '/docs', new Set())).toEqual([]);
  });
});
