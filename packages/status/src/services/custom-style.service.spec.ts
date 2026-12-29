import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { customTextLimits } from '../constants/custom-text-limits.constant.js';
import { CustomTextFault } from '../enums/custom-text-fault.enum.js';
import type { ISitePage } from '../interfaces/i-site-page.js';
import { createStatusPageServices } from '../status-page.module.js';
import {
  createGoodDayModel,
  createIncidentModel,
} from '../test-support/front-page-models.spec-support.js';
import { CustomStyleService } from './custom-style.service.js';

const service = new CustomStyleService();

/** The stylesheet of the other brand in the approved mockups. */
const otherBrand = readFileSync(
  new URL(
    '../../../../wiki/07-implementation/phase-4/f50-status-page-mockups-v1/overrides.css',
    import.meta.url,
  ),
  'utf8',
);

/** Draws the front page during an incident, with the files it loads. */
async function drawPage(fields: Partial<ISitePage>): Promise<{ styles: string[]; html: string }> {
  const model = createIncidentModel();
  const page = { ...model.page, ...fields };
  const { assets, frontPage } = createStatusPageServices();
  const { files, ...keys } = await assets.createAssets(page);
  const html = frontPage.renderFrontPage({ ...model, page }, { ...keys, scriptKey: null });
  const texts = new Map(files.map(({ body, key }) => [`/${key}`, new TextDecoder().decode(body)]));
  const links = html.toString().matchAll(/<link rel="stylesheet" href="([^"]+)">/g);
  return {
    html: html.toString(),
    styles: [...links].map(([, address = '']) => texts.get(address) ?? ''),
  };
}

describe("the team's own CSS (F50, task 1781)", () => {
  it('loads the own style after ours, as a file', async () => {
    const own = '/* </style><script>alert(1)</script> */ .panel { color: red; }';

    const { html, styles } = await drawPage({ customCss: own });

    expect(styles).toHaveLength(2);
    expect(styles[0]).toContain('--status-surface');
    expect(styles[1]).toBe(own);
    expect(html).not.toMatch(/<style|alert\(1\)/);
    expect((await drawPage({ customCss: null })).styles).toHaveLength(1);
  });

  it('shows the page as another brand with CSS alone', async () => {
    expect(service.findProblem(otherBrand)).toBeNull();

    const own = await drawPage({ customCss: otherBrand });
    const ours = await drawPage({ customCss: null });

    expect(own.styles[1]).toBe(otherBrand);
    expect(own.html.replace(/<link rel="stylesheet" href="[^"]+">\n/g, '')).toBe(
      ours.html.replace(/<link rel="stylesheet" href="[^"]+">\n/g, ''),
    );
  });

  it('holds the own style in the preview itself', () => {
    const { page } = createGoodDayModel();
    const { assets } = createStatusPageServices();
    const { customStyleKey } = assets.createInlineAssets({ ...page, customCss: 'a {}' });

    expect(customStyleKey).toBe(`data:text/css;base64,${btoa('a {}')}`);
  });

  it.each([
    ['url(https://cdn.example.com/a.png)', 'https://cdn.example.com/a.png', 22],
    ['url("//cdn.example.com/a.png")', '//cdn.example.com/a.png', 26],
    [String.raw`u\72l(https://cdn.example.com/a.png)`, 'https://cdn.example.com/a.png', 22],
    [String.raw`url(\68ttps://cdn.example.com/a.png)`, 'https://cdn.example.com/a.png', 22],
    [String.raw`url("\\\\cdn.example.com/a.png")`, String.raw`\\cdn.example.com/a.png`, 26],
    ['image-set("http://cdn.example.com/a.png" 1x)', 'http://cdn.example.com/a.png', 32],
    ['src("https://cdn.example.com/a.png")', 'https://cdn.example.com/a.png', 26],
  ])('refuses a file of another host in %s, and names the place', (value, subject, column) => {
    expect(service.findProblem(`a {}\n.panel { background: ${value}; }`)).toEqual({
      ...{ fault: CustomTextFault.otherHost, subject, line: 2, column },
    });
  });

  it('refuses a stylesheet of another host', () => {
    for (const address of ['"https://a.example/a.css"', 'url(https://a.example/a.css)']) {
      expect(service.findProblem(`/* fonts */ @import ${address};`)).toMatchObject({
        ...{ fault: CustomTextFault.otherHost, subject: 'https://a.example/a.css' },
        ...{ line: 1, column: 21 },
      });
    }
  });

  it('takes files of the page itself, and texts that load nothing', () => {
    const css = [
      '@import "/fonts/brand.css";',
      "@font-face { font-family: 'Brand'; src: url(/fonts/brand.woff2) format('woff2'); }",
      ".status-header { background: url('data:image/png;base64,AA=='); }",
      ".panel::before { content: 'https://example.com'; } /* url(https://a.example/) */",
      '@media (400px <width) { .panel { filter: url(#shadow); } }',
      '.unknown { colour: ; ',
    ].join('\n');

    expect(service.findProblem(css)).toBeNull();
  });

  it('refuses the tags around a style, and one that is too long', () => {
    expect(service.findProblem('\n  <style>\n.panel {}')).toEqual({
      ...{ fault: CustomTextFault.tagInCss, subject: '', line: 2, column: 3 },
    });
    expect(service.findProblem('.panel {}\n</style>')).toMatchObject({ line: 2, column: 1 });
    const comment = (length: number): string => `/*${'ä'.repeat(length / 2 - 2)}*/`;
    expect(service.findProblem(comment(customTextLimits.cssBytes))).toBeNull();
    expect(service.findProblem(comment(customTextLimits.cssBytes + 2))?.fault).toBe(
      CustomTextFault.tooLong,
    );
  });
});
