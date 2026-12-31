import { describe, expect, it } from 'vitest';

import { drawMarkdown } from '../../../status/src/services/draw-markdown.function.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import { readInstatusFixture } from '../test-support/instatus-stand-in.spec-support.js';
import { HtmlToMarkdownService } from './html-to-markdown.service.js';
import { keepMarkdownSigns } from './instatus-text.function.js';

/** @returns the text as readers here see it. */
function draw(messageHtml: string): string {
  return drawMarkdown(new HtmlToMarkdownService().convert(keepMarkdownSigns(messageHtml)), 3);
}

describe('keepMarkdownSigns (F50, task 1908)', () => {
  it('shows the signs of Markdown that somebody sent as Instatus shows them', () => {
    const incidents = readInstatusFixture<IJsonObject[]>('incidents');
    const night = incidents.find(({ id }) => id === 'cm0night00000000000000000');
    const [first] = night?.updates as IJsonObject[];

    const drawn = draw(first?.messageHtml as string);

    expect(drawn).toContain('**Bold** and _italic_ and `code`, a [link](');
    expect(drawn).toContain('const x = 1 &lt; 2;');
    // Its one tag was sent as a tag.
    expect(drawn).toContain('<strong>tag</strong>');
    expect(drawn).not.toMatch(/<(em|code|pre|ul|ol|li|table|h\d)\b/);
  });

  it('keeps what is HTML', () => {
    expect(draw('<p>Tag <strong>strong</strong></p><ul><li>one</li></ul>')).toBe(
      '<p>Tag <strong>strong</strong></p>\n<ul>\n<li>one</li>\n</ul>',
    );
    expect(draw('<p>See <a href="https://example.com/a_b">this_and *that*</a></p>')).toBe(
      '<p>See <a href="https://example.com/a_b">this_and *that*</a></p>',
    );
    expect(draw('<p>Set <code>a_b * [c]</code></p>')).toBe('<p>Set <code>a_b * [c]</code></p>');
  });

  it.each(['# One', '1. One', '- One', '+ One', '| a |\n| --- |\n| b |', '    One', 'One\n==='])(
    'draws %j as a paragraph',
    (text) => {
      expect(draw(text)).toMatch(/^<p>[^<]*<\/p>$/);
    },
  );

  it('keeps the spaces beside a tag within a line', () => {
    expect(
      draw(
        '<p>The <strong>gate</strong> is <em>open</em> <a href="https://e.com/">now</a> - yes</p>',
      ),
    ).toBe(
      '<p>The <strong>gate</strong> is <em>open</em> <a href="https://e.com/">now</a> - yes</p>',
    );
    expect(draw('Set <code>x</code> to 1.\n    Then wait.')).toBe(
      '<p>Set <code>x</code> to 1.\nThen wait.</p>',
    );
  });
});
