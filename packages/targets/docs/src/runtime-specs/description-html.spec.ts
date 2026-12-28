import process from 'node:process';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { renderDescription as renderAt } from '../../runtime/lib/description-html.js';
import { listHtmlElements } from '../test-support/html-elements.spec-support.js';

const renderDescription = (description: string): string => renderAt(description, 'pets', '/');

const listTags = (html: string): string[] => listHtmlElements(html).map(({ tag }) => tag);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('renderDescription (M20 task 1549)', () => {
  it('renders Markdown: emphasis, code, links, lists and a table', () => {
    const html = renderDescription(
      'A **pet**, see [docs](https://example.com) and `GET /pets`.\n\n- one\n\n| a | b |\n| - | - |\n| 1 | 2 |',
    );
    expect(html).toContain('<strong>pet</strong>');
    expect(html).toContain('<a href="https://example.com">docs</a>');
    expect(html).toContain('<code>GET /pets</code>');
    expect(html).toContain('<li>one</li>');
    expect(html).toContain('<td>1</td>');
  });

  it('keeps harmless raw HTML and reads the Markdown around it', () => {
    expect(renderDescription('Up to <b>10</b><br>per *page*')).toBe(
      '<p>Up to <b>10</b><br>per <em>page</em></p>',
    );
  });

  it.each([
    ['a script', 'a <script>alert(1)</script> b'],
    ['an upper-case script', '<SCRIPT SRC=https://evil.example/x.js></SCRIPT>'],
    ['a script split by nesting', '<scr<script>ipt>alert(1)</scr</script>ipt>'],
    ['an image with an error handler', '<img src=x onerror=alert(1)>'],
    ['an SVG with a load handler', '<svg onload=alert(1)><script>alert(1)</script></svg>'],
    ['a MathML namespace trick', '<math><mtext><table><mglyph><style><img src=x onerror=alert(1)>'],
    ['an iframe', '<iframe srcdoc="<script>alert(1)</script>"></iframe>'],
    ['a style element', '<style>body { display: none }</style>'],
    [
      'a form',
      '<form action="https://evil.example"><input name="password"><button>Go</button></form>',
    ],
    [
      'a base and a meta',
      '<base href="https://evil.example/"><meta http-equiv="refresh" content="0">',
    ],
    ['an object and an embed', '<object data="x"></object><embed src="x">'],
    ['a template', '<template><script>alert(1)</script></template>'],
    ['a noscript trick', '<noscript><p title="</noscript><img src=x onerror=alert(1)>">'],
    ['a comment', '<!-- <img src=x onerror=alert(1)> -->x'],
  ])('drops %s', (_name, description) => {
    const html = renderDescription(description);
    const allowed = ['p', 'b', 'table', 'input', 'img'];
    for (const { tag, attributes } of listHtmlElements(html)) {
      expect(allowed).toContain(tag);
      expect(Object.keys(attributes).filter((name) => /^on/iu.test(name))).toEqual([]);
      expect(attributes).not.toHaveProperty('name');
    }
    expect(html).not.toMatch(/<!--|display: none/u);
  });

  it('drops event handlers, styles and classes from allowed tags', () => {
    const html = renderDescription(
      '<b onclick="alert(1)" style="position:fixed" class="sl-hidden" data-pagefind-ignore>x</b>',
    );
    expect(html).toBe('<p><b>x</b></p>');
  });

  it.each([
    '[x](javascript:alert(1))',
    '[x](JaVaScRiPt:alert(1))',
    '<a href="javascript:alert(1)">x</a>',
    '<a href="&#106;avascript:alert(1)">x</a>',
    '<a href="java\nscript:alert(1)">x</a>',
    '<a href=" javascript:alert(1)">x</a>',
    '<a href="\u0001javascript:alert(1)">x</a>',
    '<a href="data:text/html,<script>alert(1)</script>">x</a>',
    '<a href="vbscript:msgbox(1)">x</a>',
    '<a href="irc://evil.example">x</a>',
    '<javascript:alert(1)>',
  ])('leaves no target on %j', (description) => {
    for (const { attributes } of listHtmlElements(renderDescription(description))) {
      expect(attributes).not.toHaveProperty('href');
    }
  });

  it('keeps http, https, mailto and site links', () => {
    const targets = ['http://a.example', 'https://a.example', 'mailto:a@a.example', '/guide/'];
    for (const target of targets) {
      expect(renderDescription(`[x](${target})`)).toContain(`href="${target}"`);
    }
  });

  it('prefixes ids and names, so a description cannot shadow the page', () => {
    const html = renderDescription('<b id="parameters">x</b> [up](#parameters)');
    expect(html).toContain('id="user-content-parameters"');
    expect(html).toContain('href="#user-content-parameters"');
  });

  it('closes tags the description leaves open, and ignores stray closing ones', () => {
    expect(renderDescription('<b>bold <i>both')).toBe('<p><b>bold <i>both</i></b></p>');
    expect(renderDescription('</div></main></body>after')).toBe('after');
    expect(listTags(renderDescription('<table><tr><td>open'))).toEqual([
      'table',
      'tbody',
      'tr',
      'td',
    ]);
  });

  it('starts its headings at level 3, under the page’s own', () => {
    expect(renderDescription('# One\n\n## Two\n\n###### Six')).toBe(
      '<h3>One</h3>\n<h4>Two</h4>\n<h6>Six</h6>',
    );
    expect(renderDescription('## Only\n\n<h3>Raw</h3>')).toBe('<h3>Only</h3>\n<h4>Raw</h4>');
  });

  it.each([
    [
      'Send to /accounts/<id>/cards; Array<Foo>',
      '<p>Send to /accounts/&#x3C;id>/cards; Array&#x3C;Foo></p>',
    ],
    ['list<string> of a', '<p>list&#x3C;string> of a</p>'],
    ['Set <token> to **x**', '<p>Set &#x3C;token> to <strong>x</strong></p>'],
    ['<id>5</id>', '<p>&#x3C;id>5&#x3C;/id></p>'],
    ['<div>\nBearer <token>\n</div>', '<div>\nBearer &#x3C;token>\n</div>'],
  ])('keeps a placeholder in angle brackets as text: %j', (description, html) => {
    expect(renderDescription(description)).toBe(html);
  });

  it.each([
    ['Get /files/<a> or /files/<b>/c', '<p>Get /files/&#x3C;a> or /files/&#x3C;b>/c</p>'],
    ['Get /books/<title>/pages', '<p>Get /books/&#x3C;title>/pages</p>'],
    ['Set the <address> of it', '<p>Set the &#x3C;address> of it</p>'],
    ['Get ?name=<input>&all', '<p>Get ?name=&#x3C;input>&#x26;all</p>'],
    ['one/<br>two', '<p>one/<br>two</p>'],
    ['either/<b>or</b>', '<p>either/<b>or</b></p>'],
    ['a <b>bold word', '<p>a <b>bold word</b></p>'],
  ])('keeps an HTML name that is a placeholder as text, and markup as markup: %j', (text, html) => {
    expect(renderDescription(text)).toBe(html);
  });

  it('keeps a site link inside a site with a base path', () => {
    const description =
      '[a](/guide/) [b](/docs/guide/) [c](//other.example/) [d](guide/) ![e](/pet.png) <a href="/raw">f</a>';
    const targets = listHtmlElements(renderAt(description, 'pets', '/docs/')).flatMap(
      ({ attributes }) => [attributes.href ?? attributes.src ?? []].flat(),
    );
    expect(targets).toEqual([
      '/docs/guide/',
      '/docs/guide/',
      '//other.example/',
      'guide/',
      '/docs/pet.png',
      '/docs/raw',
    ]);
  });

  it('shows a description it cannot render as plain text, and names its owner', () => {
    const warn = vi.spyOn(process, 'emitWarning').mockReturnValue();
    const description = `${'<b>'.repeat(20_000)}<script>alert(1)</script>`;
    const html = renderAt(description, 'POST /pets', '/');
    expect(listTags(html)).toEqual(['p']);
    expect(listHtmlElements(html)[0]?.text).toBe(description);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      expect.stringMatching(/POST \/pets.*plain text/u),
      { code: 'Docs/DescriptionNotRendered' },
    );
  });

  it('gives an empty text for a description that holds nothing', () => {
    expect(renderDescription('  \n')).toBe('');
    expect(renderDescription('<script>alert(1)</script>')).toBe('');
  });
});
