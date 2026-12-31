import { drawMarkdown } from '../../../status/src/services/draw-markdown.function.js';
import { describe, expect, it } from 'vitest';

import { HtmlToMarkdownService } from './html-to-markdown.service.js';

const service = new HtmlToMarkdownService();

/** @returns what readers get of a text that comes over. */
function draw(text: string): string {
  return drawMarkdown(service.convert(text), 3);
}

describe('HtmlToMarkdownService (F50, task 1805)', () => {
  it('turns the allowed tags into Markdown and keeps the rest as text', () => {
    const turned: ReadonlyArray<readonly [string, string]> = [
      ['<p>One.</p><p>Two.</p>', 'One.\n\nTwo.'],
      ['<p>\n    One.\n</p>\n\n    Two.', 'One.\n\nTwo.'],
      ['<p>One.<p>Two.', 'One.\n\nTwo.'],
      ['One.<br>Two.<BR />\n    Three.<br/><br/>Four.', 'One.  \nTwo.  \nThree.\n\nFour.'],
      [
        '<b>a</b> <strong> b </strong>c <i>d</i> <em>e</em> <b><i>f</i></b>',
        '**a**  **b** c *d* *e* ***f***',
      ],
      ['<b>One.<br></b>Two. <b></b>', '**One.**  \nTwo.'],
      ['<b><p>One.</p><p>Two.</p></b>', 'One.\n\nTwo.'],
      [
        'See <a target="_blank" href="https://example.com/a?b=1&amp;c=2">the [b]\ndetails</a>.',
        String.raw`See [the \[b\] details](<https://example.com/a?b=1&amp;c=2>).`,
      ],
      [
        "<a href='mailto:help@example.com'></a>",
        '[mailto:help@example.com](<mailto:help@example.com>)',
      ],
      ['<img alt="Graph" src=https://example.com/a.png>', '[Graph](<https://example.com/a.png>)'],
      ['<h2>What\nhappened</h2>A disk.<hr>', '## What happened\n\nA disk.\n\n---'],
      ['<big>a</big> <small>b</small> <tt>c &lt; d</tt>', 'a b `c < d`'],
      [
        'Now:<ul>\n  <li>one</li>\n  <li>two<ol><li>three<li>four</ol></li></ul>Then.',
        'Now:\n\n- one\n- two\n\n  1. three\n  2. four\n\nThen.',
      ],
    ];
    for (const [html, markdown] of turned) expect(service.convert(html)).toBe(markdown);

    const kept = [
      ...['A < B, and C > D', '- found\n- being fixed', '    code\n\n\n# Title  \nx &amp; y'],
      ...['<script>alert(1)</script>', '<div onclick="x()">a</div>', '<b>never closed', 'a</b>'],
      ...[
        '`<p>` and ```\n<b>x</b>\n```',
        '<a href="javascript:alert(1)">x</a>',
        '<a name="b">x</a>',
      ],
      ...['<img src="data:image/svg+xml,x" onerror="alert(1)">', '<a href="/incidents/1">x</a>'],
      '<iframe src="https://example.com"></iframe>',
    ];
    for (const text of kept) expect(service.convert(text)).toBe(text);
  });

  it('gives readers nothing that runs, whatever was typed', () => {
    const hostile = [
      '<p><script>alert(1)</script></p>',
      '<b><img src=x onerror=alert(1)></b><br>',
      '<p><a href="java&#115;cript:alert(1)">x</a><a href=" javascript:alert(1)">y</a></p>',
      '<a href="https://example.com/\'onmouseover=alert(1)">x</a>',
      '<a href="https://example.com/>)<script>alert(1)</script>">x</a>',
      '<a href="https://example.com">](<javascript:alert(1)>) [x](javascript:alert(1))</a>',
      '<img alt="](javascript:alert(1))" src="https://example.com/a.png">',
      '<p><svg/onload=alert(1)></p>',
    ];
    for (const text of hostile) {
      const markup = draw(text);
      const tags = [...markup.matchAll(/<\/?([a-z]\w*)([^>]*)>/g)];
      for (const [tag, name, attributes = ''] of tags) {
        expect(['p', 'a', 'strong', 'em', 'br'], tag).toContain(name);
        expect(attributes, tag).toMatch(/^( href="https:\/\/example\.com[^"]*")?( \/)?$/);
      }
    }
  });

  it('takes no longer for a hostile text than for any other', () => {
    const many = 25_000;
    const texts = [
      '<p ',
      '<b>',
      '</b>',
      '<b></i>',
      '<br>',
      '<ul><li>',
      '```',
      '`',
      '<a href=" ',
      ' ',
    ];
    const startedAt = performance.now();
    for (const text of texts) {
      service.convert(`${text.repeat(many)}<br>`);
      service.convert(`<b>${text.repeat(many)}</b>`);
    }
    // Any step that goes by the square of the length takes minutes here.
    expect(performance.now() - startedAt).toBeLessThan(5_000);
  });
});
