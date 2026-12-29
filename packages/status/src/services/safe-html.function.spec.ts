import { describe, expect, it } from 'vitest';

import { HtmlAttributeUnquotedException } from '../exceptions/html-attribute-unquoted.exception.js';
import { safeHtml } from './safe-html.function.js';

describe('safeHtml (F50, task 1745)', () => {
  it('escapes every value and leaves markup it made itself alone', () => {
    const hostile = `"><script>alert('1')</script>&`;
    const items = ['<b>', 'c'].map((text) => safeHtml`<li>${text}</li>`);

    expect(safeHtml`<p title="${hostile}">${3}</p><ul>${items}</ul>`.toString()).toBe(
      '<p title="&quot;&gt;&lt;script&gt;alert(&#39;1&#39;)&lt;/script&gt;&amp;">3</p>' +
        '<ul><li>&lt;b&gt;</li><li>c</li></ul>',
    );
  });

  it('does not take text, or what looks like markup, for markup', () => {
    // @ts-expect-error -- a string is no SafeHtml.
    const markup: ReturnType<typeof safeHtml> = '<b>text</b>';
    // @ts-expect-error -- neither is an object of the same shape.
    const lookAlike: ReturnType<typeof safeHtml> = { toString: () => '<b>text</b>' };

    expect(safeHtml`${markup}`.toString()).toBe('&lt;b&gt;text&lt;/b&gt;');
    expect(() => safeHtml`${lookAlike}`).toThrow();
  });

  it('refuses a value in an attribute without quotes', () => {
    expect(() => safeHtml`<a href=${'x onclick'}>x</a>`).toThrow(HtmlAttributeUnquotedException);
    expect(safeHtml`<a href="${'a='}${'b'}">x</a>`.toString()).toBe('<a href="a=b">x</a>');
  });
});
