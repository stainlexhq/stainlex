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
      ['a<script><!-- <script>x --> y</script>b', 'ab'],
      ['a<noscript>x</noscript>b<title>x</title>c<svg><text>x</text></svg>d', 'abcd'],
      ['a<dialog>x</dialog>b<object><p>x</p></object>c', 'abc'],
      ['a<svg/>b<svg width="1" />c<svg><svg/><title/>x</svg>d', 'abcd'],
      // A browser does not close these by the slash.
      ['a<svg width=1/>x</svg>b<div hidden/>x</div>c', 'abc'],
    ];
    for (const [text, visible] of cases) expect(removeHiddenHtml(text), text).toBe(visible);
  });

  it('drops what a browser takes for a comment or never draws', () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['a<? note ?>b<?php echo "x" ?>c<?>d', 'abcd'],
      ['a<! note >b<!DOCTYPE html>c<![CDATA[ note ]]>d<!>e', 'abcde'],
      ['a</ note >b</3 note>c</>d</\n"note">e', 'abcde'],
      // It ends at the first `>`, in quotes too, and goes to the end without one.
      ['a<? "x > y" ?>b', 'a y" ?>b'],
      ['Seen. <? note <b>x</b', 'Seen. x</b'],
      ['Seen. <! note', 'Seen. '],
      ['<3 <!', '<3 '],
      ['a<div hidden><? </div> ?>x</div>b', 'ab'],
      ['a<input type="hidden" value="note">b<INPUT value=x TYPE = HID&#68;EN>c', 'abc'],
      ['a<o:p hidden>x</o:p>b<my_note style="display:none">x</my_note>c', 'abc'],
      ['a<div popover>x</div>b<rp>x</rp>c', 'abc'],
      ['a<meter value="1">x</meter>b<progress>x</progress>c', 'abc'],
      ['a<meta name="x" content="note">b<link title="note">c<param value="note">d', 'abcd'],
    ];
    for (const [text, visible] of cases) expect(removeHiddenHtml(text), text).toBe(visible);
  });

  it('drops what a style hides', () => {
    const styles = [
      ...['visibility:hidden', 'visibility: collapse', 'content-visibility:hidden', 'opacity: 0'],
      ...['opacity:.0', 'opacity:0%!important', 'font-size:0px', 'color:transparent'],
      ...[
        'color:rgba(1, 2, 3, 0)',
        'color:rgb(1 2 3 / 0%)',
        'display&#58;none',
        'display&colon;none',
      ],
      ...['display:/* y */none', '/* x; */display:none', String.raw`\64isplay:none`],
      ...[
        'height:0;overflow:hidden',
        'overflow-x: clip; max-width:0.0em',
        'width:0;overflow:hidden',
      ],
      ...[
        'position:absolute;left:-9999px',
        'top:-100vh',
        'text-indent:-999em',
        'margin-left:-9999px',
      ],
      ...['margin:0 0 0 -9999px', 'margin-left:-100%', 'transform:translateX(-100%)'],
      ...['transform:translate(0, 9999px)', 'translate:-100vw', 'transform:scale(0)', 'scale:0'],
      ...['transform:scale(1, 0.0)', 'clip:rect(0 0 0 0)', 'clip-path:inset(50%)'],
      'display:none;display:block',
    ];
    for (const style of styles) {
      expect(removeHiddenHtml(`a<b style="${style}">x</b>b`), style).toBe('ab');
    }
  });

  it('keeps what readers see in spite of its style', () => {
    const styles = [
      ...['color:#333;opacity:0.9;line-height:0;width:100%;margin:-4px', 'opacity:0.05'],
      ...['height:0', 'width:0', 'max-height:0px;overflow:visible', 'height:20px;overflow:hidden'],
      ...['transform:translateY(0)', 'transform:translate(-50%, 0.125em)', 'translate:0 100px'],
      ...['transform:scale(1.05)', 'transform:scale(0.5)', 'transform:none'],
      ...['clip-path:none', 'clip:auto', 'clip-path:inset(0)'],
      ...['margin-top:-100px', 'margin:-100px 0 0', 'text-indent:-20px', 'left:-10px;top:0'],
      ...['color:rgba(255, 0, 0)', 'color:rgba(0,0,0,0.87)', 'background-color:transparent'],
    ];
    for (const style of styles) {
      const text = `a<b style="${style}">x</b>b`;
      expect(removeHiddenHtml(text), style).toBe(text);
    }
    expect(removeHiddenHtml('<dialog open>x</dialog>')).toBe('<dialog open>x</dialog>');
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
      ...['<div never ends hidden', '<3', 'a </', '`<? echo 1 ?>` and `</ x>`'],
      ...['<https://example.com/hidden>', '<help@example.com>', '<input type="text" value="x">'],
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
      ...['<script><!--<script></script>', '<!-- --!', '<p style="/*', '<svg/>', '<svg><svg/>'],
      ...[
        '<?',
        '</ ',
        '<!x',
        '<a:',
        '<a<a',
        `<${'a'.repeat(50)}`,
        '<div hidden><?',
        '<input type=',
      ],
      ...['<b style="translate:', '<b style="margin:-', '<b style="color:rgba(0,'],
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
