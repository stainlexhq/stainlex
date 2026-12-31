import { readThreadTimeMs } from '../../../monitor/src/test-support/thread-time.spec-support.js';
import { drawMarkdown } from '../../../status/src/services/draw-markdown.function.js';
import { toPlainText } from '../../../status/src/test-support/plain-text.spec-support.js';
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
      ...['<div onclick="x()">a</div>', '<b>never closed', 'a</b>'],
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

  it('brings nothing over that no reader saw there', () => {
    expect(service.convert('Working.<!-- internal note -->')).toBe('Working.');
    expect(service.convert('<p>One.<!-- <b>note</b> --></p><script>alert(1)</script>Two.')).toBe(
      'One.\n\nTwo.',
    );
    expect(service.convert('`<!-- an example -->`')).toBe('`<!-- an example -->`');
  });

  it('turns what is odd but allowed', () => {
    const turned: ReadonlyArray<readonly [string, string]> = [
      ['One.</p>Two.', 'One.\n\nTwo.'],
      ['Now:<li>one</li>Then.', 'Now:\n\n- one\n\nThen.'],
      ['<ul>These:<li>one</li></ul>', 'These:\n\n- one'],
      ['<ol><li> </li><li>one</li><li></li><li>two</li></ol>', '1. one\n2. two'],
      ['<code>a &quot;b&quot; &#39;c&#39; &gt; &amp;lt;</code>', '`a "b" \'c\' > &lt;`'],
      ['<code>a\n<br>b</code> <tt></tt>', '`a b`'],
      ['<code>a`b</code>', 'a`b'],
      ['<code><b>a</b></code>', '`a`'],
      [
        String.raw`<a href="https://example.com">\[a\] [b]</a>`,
        String.raw`[\[a\] \[b\]](<https://example.com>)`,
      ],
      ['<a href="https://example.com/a b\\c">x</a>', '[x](<https://example.com/a%20b%5Cc>)'],
      [
        '<a href="mailto:a@example.com?a=1&amp;b=2">x</a>',
        '[x](<mailto:a@example.com?a=1&amp;b=2>)',
      ],
      [
        '<img src="https://example.com/a.png">',
        String.raw`[https://example.com/a.png](<https://example.com/a.png>)`,
      ],
      [
        '<a href="https://example.com"><img alt="x" src="https://example.com/a.png"></a>',
        '[x](<https://example.com/a.png>) [https://example.com](<https://example.com>)',
      ],
      ['<h2></h2>One.', 'One.'],
      ['One.<b><br></b>Two.', 'One.  \nTwo.'],
    ];
    for (const [html, markdown] of turned) expect(service.convert(html), html).toBe(markdown);
  });

  it('opens thirty tags in each other, and takes more for text', () => {
    const nest = (count: number): string =>
      `${'<small>'.repeat(count)}a${'</small>'.repeat(count)}`;
    expect(service.convert(nest(30))).toBe('a');
    expect(service.convert(nest(31))).toBe('<small>a</small>');
  });

  it('shows readers no sign of emphasis, whatever stands beside it', () => {
    expect(service.convert('<b>Note:</b>We')).toBe('**Note**:We');
    const befores = ['', 'a', ' ', 'a ', '(', '<i>c</i>', '<b>c</b>', 'a:'];
    const inners = [
      ...[
        'x',
        'x:',
        ':',
        '"x"',
        '(x)',
        'x...',
        ' x: ',
        '<i>x.</i>',
        '<i>x</i>y',
        '<code>x</code>',
        '€x',
      ],
      '<a href="https://example.com">x</a>',
    ];
    const afters = ['', 'b', ' ', ' b', ',', '.b', '<i>y</i>', '<b>y</b>', '<b>"y"</b>', '<br>b'];
    const toText = (markup: string): string =>
      toPlainText(markup).replaceAll('&quot;', '"').replaceAll(/\s+/g, '');
    for (const tag of ['b', 'i']) {
      for (const before of befores) {
        for (const inner of inners) {
          for (const after of afters) {
            const html = `${before}<${tag}>${inner}</${tag}>${after}`;
            expect(toText(draw(html)), html).toBe(toText(html));
          }
        }
      }
    }
    // Where it can stand out, it does.
    expect(draw('a <b>x:</b>b')).toBe('<p>a <strong>x</strong>:b</p>');
    expect(draw('<b>x</b><i>y</i>')).toBe('<p><strong>x</strong><em>y</em></p>');
    expect(draw('<b>x</b><b>y</b>')).toBe('<p><strong>xy</strong></p>');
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
    const startedAt = readThreadTimeMs();
    for (const text of texts) {
      service.convert(`${text.repeat(many)}<br>`);
      service.convert(`<b>${text.repeat(many)}</b>`);
    }
    // Any step that goes by the square of the length takes minutes here.
    expect(readThreadTimeMs() - startedAt).toBeLessThan(5_000);
  });
});
