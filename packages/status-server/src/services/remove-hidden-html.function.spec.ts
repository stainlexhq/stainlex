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
        '</script>',
      ],
      ...['<div never ends hidden', '<3 <!'],
    ];
    for (const text of kept) expect(removeHiddenHtml(text), text).toBe(text);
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
