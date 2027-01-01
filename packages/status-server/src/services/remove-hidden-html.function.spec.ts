import { describe, expect, it } from 'vitest';

import { readThreadTimeMs } from '../../../monitor/src/test-support/thread-time.spec-support.js';
import { removeHiddenHtml } from './remove-hidden-html.function.js';

describe('removeHiddenHtml (F50, task 1907)', () => {
  it('drops what no reader sees', () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['a<!-- internal note -->b', 'ab'],
      ['a<!-- one\n> two -- three -->b<!---->c<!-->d', 'abcd'],
      ['Seen. <!-- never ends <b>x</b>', 'Seen. '],
      ['a<script>if (a < b) { "</b>" }</script>b', 'ab'],
      ['a<STYLE type="text/css">p > b {}</Style >b', 'ab'],
      ['a<template><template>x</template>y</template>b', 'ab'],
      ['a<script src="x">never ends', 'a'],
      ['a<div hidden><div>x</div><!-- </div> --> y</div>b', 'ab'],
      ['a<div title="1 > 0" hidden="">x</div>b', 'ab'],
      ['a<span style="color: red; Display : NONE">x <i>y</i></span>b', 'ab'],
      ["a<span style = 'display:none!important'>x</span>b", 'ab'],
      ['a<p hidden>x<p>b</p>', 'a<p>b</p>'],
      ['a<img hidden src="https://example.com/a.png">b<br hidden>c', 'abc'],
      ['<b>a<!-- x --></b>', '<b>a</b>'],
      ['it`s <!-- x\n` --> on', 'it`s  on'],
      ['``` <!-- x --> on', '```  on'],
      ['a<!-- x --!>b', 'ab'],
      ['a<script><!-- <script>x</script> y --></script>b', 'ab'],
      ['a<noscript>x</noscript>b<title>x</title>c<svg><text>x</text></svg>d', 'abcd'],
      ['a<b style="visibility:hidden">x</b>b<b style="opacity: 0">x</b>c', 'abc'],
      ['a<b style="font-size:0px">x</b>b<b style="position:absolute;left:-9999px">x</b>c', 'abc'],
      ['a<b style="display&#58;none">x</b>b<b style="display:/* y */none">x</b>c', 'abc'],
      [String.raw`a<b style="\64isplay:none">x</b>b`, 'ab'],
    ];
    for (const [text, visible] of cases) expect(removeHiddenHtml(text), text).toBe(visible);
  });

  it('leaves everything else as it was typed', () => {
    const kept = [
      ...['', 'A < B, and C > D', 'a -->', '<b title="hidden">x</b>', '<p class=hidden>x</p>'],
      ...['`<!-- an example -->` and `<script>`', '```\n<!-- x -->\n<style>\n```', '<scripts>x'],
      ...[
        '<a href="https://example.com?hidden">x</a>',
        '<b style="display:block">x</b>',
        '<b style="color:#333;opacity:0.9;line-height:0;width:100%;margin:-4px">x</b>',
        '</script>',
      ],
      ...['<div never ends hidden', '<3 <!'],
    ];
    for (const text of kept) expect(removeHiddenHtml(text), text).toBe(text);
  });

  it('drops what a class hides, where somebody knows such classes', () => {
    const text = 'a<p class="mt-1 Hidden">x</p>b<p class="x">c</p>';

    expect(removeHiddenHtml(text)).toBe(text);
    expect(removeHiddenHtml(text, new Set(['hidden']))).toBe('ab<p class="x">c</p>');
  });

  it('takes no longer for a hostile text than for any other', () => {
    const pieces = [
      ...[
        '<',
        '<p ',
        '<p "',
        `<p "<p '"' `,
        '<!--',
        '<!-',
        '<script',
        '<template>',
        '<div hidden>',
      ],
      ...['`', '```', '```\n`', '<p a=', 'a=" ', ' ', '</', '<p hidden><b>', '<b hidden></b>'],
      ...['<script><!--<script></script>', '<!-- --!', '<p style="/*'],
    ];
    const startedAt = readThreadTimeMs();
    for (const piece of pieces) {
      removeHiddenHtml(piece.repeat(25_000));
      removeHiddenHtml(`<p ${piece.repeat(25_000)}">"`);
    }
    // Any step that goes by the square of the length takes minutes here.
    expect(readThreadTimeMs() - startedAt).toBeLessThan(5_000);
  });
});
