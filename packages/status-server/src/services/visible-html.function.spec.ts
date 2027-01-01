import { describe, expect, it } from 'vitest';

import { readThreadTimeMs } from '../../../monitor/src/test-support/thread-time.spec-support.js';
import { drawMarkdown } from '../../../status/src/services/draw-markdown.function.js';
import { HtmlToMarkdownService } from './html-to-markdown.service.js';
import { keepMarkdownSigns } from './instatus-text.function.js';
import { keepVisibleHtml, listVisibleAddresses, readVisibleText } from './visible-html.function.js';

/** @returns a text of Instatus as readers here see it. */
function draw(messageHtml: string): string {
  const kept = keepMarkdownSigns(keepVisibleHtml(messageHtml));
  return drawMarkdown(new HtmlToMarkdownService().convert(kept), 3);
}

describe('keepVisibleHtml (F50, task 1908)', () => {
  it.each([
    'The gate <!-- secret -->is open.',
    'The gate <!-- a > secret -- b -->is open.',
    'The gate <!-- secret --!>is open.',
    'The gate <script>let a = "<p>secret</p>";</script>is open.',
    'The gate <script><!-- <script>x</script>secret --></script>is open.',
    'The gate <STYLE>.secret{}</STYLE>is open.',
    'The gate <template><p>secret</p></template>is open.',
    'The gate <iframe src="https://example.com">secret</iframe>is open.',
    `The gate is open. <span title="${'x'.repeat(2_500)}" hidden>secret</span>`,
    'The gate is open. <span hidden <b>secret</span>',
    'The gate <noscript>secret</noscript>is open.',
    'The gate <svg><title>secret</title><text>secret</text></svg>is open.',
    'The gate <span hidden>secret</span>is open.',
    'The gate <span hidden="until-found"><b>a</b> <span>secret</span> secret</span>is open.',
    'The gate <span style="display: none">secret</span>is open.',
    "The gate <span STYLE='color:red; DISPLAY : NONE !important'>secret</span>is open.",
    'The gate <span style="display&#58;none">secret</span>is open.',
    'The gate <span style="display:/* x */none">secret</span>is open.',
    String.raw`The gate <span style="\64isplay:none">secret</span>is open.`,
    'The gate <span style="visibility:hidden">secret</span>is open.',
    'The gate <span style="opacity:0">secret</span>is open.',
    'The gate <span style="font-size:0px">secret</span>is open.',
    'The gate <span style="position:absolute;left:-9999px">secret</span>is open.',
    'The gate <span class="mt-1 hidden">secret</span>is open.',
    'The gate <span class="sr-only">secret</span>is open.',
    'The gate <span data-note="secret">is open.</span>',
    'The gate <input type="hidden" value="secret">is open.',
    'The gate <b title="a > secret">is</b> open.',
    'The gate <a href="javascript:secret()">is</a> open.',
    'The gate <b><span hidden></b>secret</span>is open.',
    'The gate <? secret ?>is open.',
    'The gate <! secret >is open.',
    'The gate </ secret >is open.',
    'The gate <div hidden><? </div> ?>secret</div>is open.',
    'The gate <o:p hidden>secret</o:p>is open.',
    'The gate <span popover>secret</span>is open.',
    'The gate <rp>secret</rp>is open.',
    'The gate <meter value="1">secret</meter>is open.',
    'The gate <progress>secret</progress>is open.',
    'The gate <param value="secret">is open.',
    'The gate is open. <!-- secret',
    'The gate is open. <span hidden>secret',
  ])('leaves out what no reader sees: %s', (html) => {
    expect(draw(html)).not.toContain('secret');
    expect(draw(html).replaceAll(/<[^>]*>/g, '')).toMatch(/^The gate is open\.\s*$/);
    expect(readVisibleText(html)).toBe('The gate is open.');
  });

  it('takes a tag between backticks for a tag, as a browser does', () => {
    expect(readVisibleText('Say `<i hidden>secret</i>` here.')).toBe('Say `` here.');
  });

  it('reads on behind a very long tag in which nothing can stand, as every page of Instatus has one in its head', () => {
    const sizes = '/_next/image?url=logo.png&amp;w=640 640w, '.repeat(60);
    const head = `<head><link rel="preload" as="image" imageSrcSet="${sizes}"/><meta content="${sizes}"></head>`;

    expect(readVisibleText(`<html>${head}<body><p>The gate is open.</p></body></html>`)).toBe(
      'The gate is open.',
    );
  });

  it('keeps the words that stand in a style that shows them', () => {
    const html =
      '<div style="color:#333;opacity:0.9;width:100%;margin-left:-4px"><span class="x" style="font-size:10px">Seen</span></div>';

    expect(draw(html)).toBe('<p>Seen</p>');
  });

  it('keeps a picture as its address, without the words behind it', () => {
    const html = '<p>Look: <img src="https://example.com/a.png" alt="secret" title="secret"></p>';

    expect(draw(html)).toContain('href="https://example.com/a.png"');
    expect(draw(html)).not.toContain('secret');
    expect([...listVisibleAddresses(html)]).toEqual(['https://example.com/a.png']);
  });

  it('writes blocks as paragraphs, and leaves no tag as a text', () => {
    expect(draw('<div>One</div><section><p>Two</p>Three</section>')).toBe(
      '<p>One</p>\n<p>Two</p>\n<p>Three</p>',
    );
    expect(draw('<p><u>One</u> <strong>two</p><p>three</strong> &lt;b&gt;</p>')).toBe(
      '<p>One <strong>two</strong></p>\n<p>three &lt;b&gt;</p>',
    );
  });

  it('takes no longer for a hostile text than for any other', () => {
    const open = '<b>'.repeat(40_000);
    const startedAt = readThreadTimeMs();
    for (const piece of ['</i>', '</b>', '</div><div>', '</i><i>', '<a href="', '</a <b', '<!--']) {
      keepVisibleHtml(open + piece.repeat(40_000));
    }
    // Any step that goes by the square of the length takes a minute here.
    expect(readThreadTimeMs() - startedAt).toBeLessThan(5_000);
  });
});
