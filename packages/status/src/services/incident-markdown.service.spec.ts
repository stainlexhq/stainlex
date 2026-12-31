import { describe, expect, it } from 'vitest';

import { IncidentMarkdownService } from './incident-markdown.service.js';

const service = new IncidentMarkdownService();

/** @returns a text drawn under a heading of the second level. */
function draw(text: string): string {
  return service.renderText(text, 3).toString();
}

/** @returns the addresses of the links in a text. */
function readLinks(text: string): string[] {
  return [...draw(text).matchAll(/<a href="([^"]*)"/g)].map(([, address = '']) => address);
}

describe('IncidentMarkdownService (F50, task 1734)', () => {
  it('draws raw HTML in Markdown as text', () => {
    const texts = [
      '<script>alert(1)</script>',
      'Hello <img src=x onerror=alert(1)> you',
      '<div onclick="alert(1)">\n\n**bold**\n\n</div>',
      '- <iframe src="https://example.com"></iframe>',
      '`<b>` and\n\n    <h1>code</h1>',
      '| a |\n| --- |\n| <svg onload=alert(1)> |',
      '# <style>*{}</style>',
      '[<b>x</b>](https://example.com "<i>")',
      '<!-- hidden -->',
      '&lt;script&gt;alert(1)&lt;/script&gt;',
    ];
    for (const text of texts) {
      const markup = draw(text);

      expect(markup).toContain('&lt;');
      expect(markup).not.toMatch(
        /<(?!\/?(?:p|a|ul|li|code|pre|strong|h3|table|thead|tbody|tr|th|td)\b)/,
      );
      expect(markup).not.toMatch(/<\w+[^>]* on\w+=/);
    }
    expect(draw('<script>alert(1)</script>')).toBe('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('keeps only https, http and mailto links', () => {
    const kept = ['https://example.com/a?b=1&c=2', 'http://example.com/', 'mailto:ana@example.com'];
    expect(kept.flatMap((address) => readLinks(`[words](${address})`))).toEqual(
      kept.map((address) => address.replaceAll('&', '&amp;')),
    );

    const refused = [
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      '&#106;avascript:alert(1)',
      'data:text/html,x',
      'vbscript:x',
      'file:///etc/passwd',
      'irc://example.com/',
      'xmpp:ana@example.com',
      '//example.com/',
      '/history',
      '#main',
      '',
    ];
    for (const address of refused) {
      expect(draw(`[**words**](<${address}>)`)).toBe('<p><strong>words</strong></p>');
    }
    expect(draw('[words][1]\n\n[1]: javascript:alert(1)')).toBe('<p>words</p>');
    expect(readLinks('<irc://example.com> <https://example.com>')).toEqual(['https://example.com']);
  });

  it('draws lists, tables, code and addresses as GitHub does', () => {
    expect(draw('- one\n- two')).toBe('<ul>\n<li>one</li>\n<li>two</li>\n</ul>');
    expect(draw('| a | b |\n| --- | --- |\n| 1 | 2 |')).toContain('<td>1</td>\n<td>2</td>');
    expect(draw('~~old~~ `new`')).toBe('<p><del>old</del> <code>new</code></p>');
    expect(readLinks('See www.example.com or write to help@example.com.')).toEqual([
      'http://www.example.com',
      'mailto:help@example.com',
    ]);
  });

  it('asks another host for no picture, and draws no field and no id', () => {
    const markup = draw(
      '![A graph](https://example.com/graph.png)\n\n- [x] done\n\nA note[^1].\n\n[^1]: The note.',
    );

    expect(markup).toContain('<a href="https://example.com/graph.png">A graph</a>');
    expect(markup).toContain('[x] done');
    expect(markup).not.toMatch(/<img|<input|<section|<sup| id=/);
  });

  it('puts headings under the one the text stands under', () => {
    expect(draw('# One\n\nTwo\n---\n\n###### Six')).toBe(
      '<h3>One</h3>\n<h4>Two</h4>\n<h6>Six</h6>',
    );
    expect(draw('## Two\n\n### Three')).toBe('<h3>Two</h3>\n<h4>Three</h4>');
    expect(service.renderText('# One', 4).toString()).toBe('<h4>One</h4>');
  });

  it('puts plain words before the text, escaped', () => {
    const lead = 'From <1> to $& *2*.';

    expect(service.renderText('It is over.', 4, lead).toString()).toBe(
      '<p>From &lt;1&gt; to $&amp; *2*. It is over.</p>',
    );
    expect(service.renderText('- a', 4, lead).toString()).toBe(
      '<p>From &lt;1&gt; to $&amp; *2*.</p>\n<ul>\n<li>a</li>\n</ul>',
    );
    expect(service.renderText('', 4, lead).toString()).toBe('<p>From &lt;1&gt; to $&amp; *2*.</p>');
    expect(draw('')).toBe('');
  });
});
