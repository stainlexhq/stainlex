import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { customTextLimits } from '../constants/custom-text-limits.constant.js';
import { CustomTextFault } from '../enums/custom-text-fault.enum.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import { createStatusPageServices } from '../status-page.module.js';
import {
  createIncidentModel,
  exampleAssets,
} from '../test-support/front-page-models.spec-support.js';
import { CustomHtmlService } from './custom-html.service.js';

const service = new CustomHtmlService();

const mockup = readFileSync(
  new URL(
    '../../../../wiki/07-implementation/phase-4/f50-status-page-mockups-v1/overrides.html',
    import.meta.url,
  ),
  'utf8',
);

/** The other brand of the approved mockups. */
const [otherHeader = ''] = /<header class="haverstock-header">.*?<\/header>/s.exec(mockup) ?? [];
const [otherFooter = ''] = /<footer class="haverstock-footer">.*?<\/footer>/s.exec(mockup) ?? [];

/** @returns the front page during an incident. */
function drawPage(fields: Partial<ISitePage>): string {
  const model = createIncidentModel();
  const page = { ...model.page, ...fields };
  return createStatusPageServices()
    .frontPage.renderFrontPage({ ...model, page }, exampleAssets)
    .toString();
}

/** @returns the fault, what it is about, and its place, in one line. */
function describeProblem(html: string): string {
  const problem = service.findProblem(html);
  return problem === null
    ? 'none'
    : `${problem.fault} ${problem.subject} ${String(problem.line)}:${String(problem.column)}`;
}

describe("the team's own header and footer (F50, task 1782)", () => {
  it('refuses a script, an event attribute and a javascript address, and names the place', () => {
    const { eventAttribute, script, unsafeAddress: scriptAddress } = CustomTextFault;
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['<p>Hi</p>\n  <script>alert(1)</script>', `${script} script 2:3`],
      ['<SCRIPT src=/a.js></SCRIPT>', `${script} script 1:1`],
      ['<svg><script href="/a.js"/></svg>', `${script} script 1:6`],
      ['<img src="/a.png" onerror="alert(1)" alt="">', `${eventAttribute} onerror 1:19`],
      ['<p\nONCLICK=alert(1)>x</p>', `${eventAttribute} onclick 2:1`],
      ['<img/src="/a.png"/onload=alert(1) alt="">', `${eventAttribute} onload 1:19`],
      ['<svg onbegin="x()"></svg>', `${eventAttribute} onbegin 1:6`],
      ['<a href="javascript:alert(1)">x</a>', `${scriptAddress} javascript:alert(1) 1:4`],
      [
        '<a href=" &#106;ava&#10;script:alert(1)">x</a>',
        `${scriptAddress}  java\nscript:alert(1) 1:4`,
      ],
      ['<a href="vbscript:x">x</a>', `${scriptAddress} vbscript:x 1:4`],
      ['<a href="data:text/html,x">x</a>', `${scriptAddress} data:text/html,x 1:4`],
    ];
    for (const [html, found] of cases) {
      expect(describeProblem(html), html).toBe(found);
    }
  });

  it('refuses a frame and a form', () => {
    for (const tag of ['iframe', 'frame', 'frameset', 'object', 'embed', 'applet']) {
      expect(describeProblem(`<${tag} src="/a"></${tag}>`)).toBe(`frame ${tag} 1:1`);
    }
    for (const tag of ['form', 'input', 'button', 'select', 'textarea']) {
      expect(describeProblem(`<p>x</p><${tag}></${tag}>`)).toBe(`form ${tag} 1:9`);
    }
  });

  it('refuses what the page would not show, or what would change the rest of it', () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['<p style="color: red">x</p>', 'style style 1:4'],
      ['<style>p {}</style>', 'style style 1:1'],
      ['<link rel="stylesheet" href="/a.css">', 'style link 1:1'],
      ['<base href="https://example.com/">', 'unknownTag base 1:1'],
      ['<meta http-equiv="refresh" content="0;url=https://example.com/">', 'unknownTag meta 1:1'],
      ['<body class="x">', 'unknownTag body 1:1'],
      ['<!doctype html><p>x</p>', 'unknownTag !doctype 1:1'],
      ['<main>x</main>', 'unknownTag main 1:1'],
      ['<h1>x</h1>', 'unknownTag h1 1:1'],
      ['<template><p>x</p></template>', 'unknownTag template 1:1'],
      ['<svg><foreignObject></foreignObject></svg>', 'unknownTag foreignobject 1:6'],
      ['<svg><style>p {}</style></svg>', 'style style 1:6'],
      ['<svg><animate attributeName="href"/></svg>', 'unknownTag animate 1:6'],
      ['<p contenteditable>x</p>', 'unknownAttribute contenteditable 1:4'],
      ['<p data-status-notice="old">x</p>', 'unknownAttribute data-status-notice 1:4'],
      [
        '<img src="https://cdn.example.com/a.png" alt="">',
        'otherHost https://cdn.example.com/a.png 1:6',
      ],
      ['<img src="//cdn.example.com/a.png" alt="">', 'otherHost //cdn.example.com/a.png 1:6'],
      [
        '<svg><use href="https://a.example/a.svg#b"/></svg>',
        'otherHost https://a.example/a.svg#b 1:11',
      ],
      ['<p id="main">x</p>', 'takenId main 1:4'],
      ['<p id="icon-ok">x</p>', 'takenId icon-ok 1:4'],
    ];
    for (const [html, found] of cases) {
      expect(describeProblem(html), html).toBe(found);
    }
    expect(service.findProblem('ä'.repeat(customTextLimits.htmlBytes / 2 + 1))?.fault).toBe(
      'tooLong',
    );
  });

  it('takes only words in the title and the description of a drawing', () => {
    const cases: ReadonlyArray<readonly [string, string]> = [
      ['<svg><title><g/></title></svg>', 'unknownTag g 1:13'],
      ['<svg><desc>x <path d="M0 0"/></desc></svg>', 'unknownTag path 1:14'],
      ['<svg><g><title><tspan>x</tspan></title></g></svg>', 'unknownTag tspan 1:16'],
      ['<svg><title>A &amp; b</title><desc>Ours</desc><g/></svg>', 'none'],
    ];
    for (const [html, found] of cases) expect(describeProblem(html), html).toBe(found);

    const page = drawPage({ customHeaderHtml: '<svg><title><g/></title></svg>' });
    expect(page).toContain('<svg><title><g></g></title></svg>');
  });

  it('takes the header and the footer of the mockup, and a drawn logo', () => {
    const logo =
      '<!-- ours --><header><a href="/" class="x"><svg viewBox="0 0 9 9" role="img" aria-label="Tidewick">' +
      '<title>Tidewick</title><defs><linearGradient id="g"><stop offset="0" stop-color="#fff"/></linearGradient></defs>' +
      '<path d="M0 0h9v9z" fill="url(#g)"/></svg></a><img src="/brand/logo.png" alt="Tidewick" width="90" height="28">' +
      '<a href="https://example.com/?a=1&b=2" target="_blank" rel="noopener">Site &amp; shop</a><br>' +
      '<a href="mailto:help@example.com">Write</a> <a href="tel:+442079460112">Call</a></header>';
    for (const html of [otherHeader, otherFooter, logo, 'Only words']) {
      expect(html).not.toBe('');
      expect(describeProblem(html)).toBe('none');
    }
  });

  it('stands in place of our header and footer, as it was written', () => {
    const page = drawPage({ customHeaderHtml: otherHeader, customFooterHtml: otherFooter });

    expect(page).toContain(otherHeader);
    expect(page).toContain(otherFooter);
    expect(page).not.toMatch(/class="status-(?:header|footer)"/);
    const order = [
      'skip-link',
      'haverstock-header',
      'status-notice',
      '<main',
      '</main>',
      'haverstock-footer',
    ];
    const places = order.map((mark) => page.indexOf(mark));
    expect(places).not.toContain(-1);
    expect(places).toEqual([...places].sort((first, second) => first - second));
    expect(drawPage({ customHeaderHtml: otherHeader })).toContain('class="status-footer"');
  });

  it('keeps the page whole when a tag is left open', () => {
    expect(describeProblem('<div>\n <p>Hi</p>')).toBe('openTag div 1:1');
    expect(describeProblem('<div><b>Hi</div>')).toBe('openTag b 1:6');
    expect(describeProblem('<div>Hi</div></div>')).toBe('strayEnd div 1:14');
    expect(describeProblem('<p>Hi</p>\n<a href="/')).toMatch(/^unreadable/);
    expect(describeProblem('<p>Hi</p> <!-- new')).toMatch(/^unreadable/);

    // A text that came into the database in another way.
    for (const html of [
      '<div class="own"><ul><li>Hi',
      '</div></header></body>Hi',
      'Hi<!-- ',
      '<div title="Hi',
    ]) {
      const page = drawPage({ customHeaderHtml: html, customFooterHtml: html });
      const [before = '', main = ''] = page.split('<main id="main">');
      expect(before.match(/<div[ >]/g)?.length ?? 0, html).toBe(
        before.match(/<\/div>/g)?.length ?? 0,
      );
      expect(before).not.toMatch(/<!--(?!.*-->)|<\/body>/s);
      expect(before).toContain('data-status-notice="old"');
      expect(main).toContain('Some card payments are failing');
      expect(page.trimEnd().endsWith('</body>\n</html>')).toBe(true);
    }
  });
});
