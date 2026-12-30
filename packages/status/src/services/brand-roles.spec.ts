import { describe, expect, it } from 'vitest';

import { statusBaseStyle } from '../constants/base-style.constant.js';
import { darkMailPalette, lightMailPalette } from '../constants/mail-palettes.constant.js';
import { neutralRoles } from '../constants/neutral-roles.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import type { IMailPalette } from '../interfaces/i-mail-palette.js';
import { createStatusPageServices } from '../status-page.module.js';
import { createDowntimeModel } from '../test-support/front-page-models.spec-support.js';
import { hubModels } from '../test-support/hub-models.spec-support.js';
import { listMailColours, type MailColourRole } from '../test-support/mail-colours.spec-support.js';
import { mailSamples } from '../test-support/mail-samples.spec-support.js';
import { resolveBrandColours } from './brand-colours.function.js';
import { listBrandNeutrals } from './brand-neutral.function.js';
import { IncidentMarkdownService } from './incident-markdown.service.js';
import { MailHtmlService } from './mail-html.service.js';
import { MailTextService } from './mail-text.service.js';
import { resolveMailPalette } from './mail-palette.function.js';
import { PageAssetService } from './page-asset.service.js';
import { PageTimeService } from './page-time.service.js';
import { SubscriberMailService } from './subscriber-mail.service.js';

/** A blue, a red that is not the red of an outage, a very light yellow and a black. */
const brands = ['#1f4fd6', '#d4002a', '#fff3a0', '#000000'];

/** What the brand colours on the page. */
const pageBrandRoles = ['accent', 'focus', 'button', 'on-button', 'glow', 'dots'];

/** What it never colours: the states, and the words of the headline, which say a state. */
const pageFixedRoles = [
  ...['ok', 'degraded', 'partial', 'major', 'maintenance', 'bar', 'bar-none'],
  ...['highlight-from', 'highlight-to'],
];

/** What only leans to its hue. */
const pageNeutralRoles = [...neutralRoles.grounds, ...neutralRoles.inks];

const mails = new SubscriberMailService(
  new PageTimeService(),
  new MailHtmlService(new IncidentMarkdownService()),
  new MailTextService(),
);

/** @returns the HTML of every mail there is, for a page with this colour. */
function composeAll(accentColour: string | null): string[] {
  return mailSamples.map(
    ({ request }) =>
      mails.compose({ ...request, page: { ...request.page, accentColour } }).html ?? '',
  );
}

/** @returns the colour a palette has for a role. */
function pickColour(palette: IMailPalette, role: MailColourRole): string | undefined {
  const [, tone] = role.split(' ');
  return tone === undefined
    ? palette[role as Exclude<MailColourRole, `tone ${string}`>]
    : palette.tones[tone as keyof IMailPalette['tones']];
}

/** @returns the stylesheet of a page with this colour. */
async function readStyle(accentColour: string | null): Promise<string> {
  const { page } = createDowntimeModel();
  const { files, styleKey } = await new PageAssetService().createAssets({ ...page, accentColour });
  return new TextDecoder().decode(files.find(({ key }) => key === styleKey)?.body);
}

/** @returns the value of each `--status-*` property that holds a colour, as the last rule for the root has it. */
function readRootColours(style: string): Map<string, string> {
  const roots = [...style.matchAll(/:root \{([^}]*)\}/g)].map(([, rules = '']) => rules).join('');
  const found = roots.matchAll(
    /--status-([\w-]+): (light-dark\((?:[^()]|\([^()]*\))*\)|#[\da-f]+)/g,
  );
  return new Map([...found].map(([, name = '', value = '']) => [name, value]));
}

describe('where each colour comes from (F50, task 1798)', () => {
  it.each(brands)('finds the role of every colour in every mail, with %s', (brand) => {
    const palettes = {
      light: resolveMailPalette(brand, PageTheme.light),
      dark: resolveMailPalette(brand, PageTheme.dark),
    };
    for (const html of composeAll(brand)) {
      const colours = listMailColours(html);
      for (const { roles, theme, value } of colours) {
        const neutrals = Object.values(palettes[theme]).filter((own) => own !== brand);
        const expected = roles.map((role) => pickColour(palettes[theme], role));
        // Where no class says what a colour is for, it is the ground or the text that the elements inside stand on.
        expect(roles.length === 0 ? neutrals : expected).toContain(value);
      }
      const found = new Set(colours.flatMap(({ roles }) => roles));
      expect([...found]).toEqual(expect.arrayContaining(['button', 'buttonLine', 'onButton']));
    }
  });

  it('leaves none of our own colours in a mail of a team that has one', () => {
    const ours = [lightMailPalette, darkMailPalette].flatMap(({ tones: _, ...colours }) =>
      Object.values(colours).filter((colour) => colour !== '#ffffff'),
    );
    // The marks of the states are the same for everybody.
    const isOfState = (role: MailColourRole): boolean => role.startsWith('tone');
    for (const html of brands.flatMap(composeAll)) {
      const theirs = listMailColours(html).filter(({ roles }) => !roles.some(isOfState));
      for (const { value } of theirs) expect(ours).not.toContain(value);
    }
  });

  it('keeps every mail as it was approved while the team has no colour', () => {
    for (const html of composeAll(null)) {
      expect(html).not.toContain('m-button-line');
      for (const { roles, theme, value } of listMailColours(html)) {
        const palette = theme === 'light' ? lightMailPalette : darkMailPalette;
        const own = roles.map((role) => pickColour(palette, role));
        expect(roles.length === 0 ? Object.values(palette) : own).toContain(value);
      }
    }
    expect(composeAll('red; }')).toEqual(composeAll(null));
  });

  it('gives every colour of the page a role, and keeps those of the states', async () => {
    const ours = readRootColours(await readStyle(null));
    expect([...ours.keys()].sort()).toEqual(
      [...pageBrandRoles, ...pageNeutralRoles, ...pageFixedRoles].sort(),
    );
    for (const brand of brands) {
      const theirs = readRootColours(await readStyle(brand));
      for (const role of pageFixedRoles) expect(theirs.get(role), role).toBe(ours.get(role));
    }
  });

  it.each(brands)(
    'leaves no green neutral and no accent of ours on the page, with %s',
    async (brand) => {
      const ours = readRootColours(await readStyle(null));
      const theirs = readRootColours(await readStyle(brand));
      const dark = new Map<string, string>(listBrandNeutrals(brand, PageTheme.dark));
      for (const [role, onLight] of listBrandNeutrals(brand, PageTheme.light)) {
        const onDark = dark.get(role) ?? '';
        expect(theirs.get(role)).toBe(`light-dark(${onLight}, ${onDark})`);
        const own = (ours.get(role) ?? '').replace('#ffffff', '');
        expect(own, role).not.toContain(onLight);
        expect(own, role).not.toContain(onDark);
      }
      expect(theirs.get('on-button')).toBe(resolveBrandColours(brand, PageTheme.light)?.onButton);
      for (const role of pageBrandRoles.filter((name) => name !== 'on-button')) {
        expect(theirs.get(role), role).not.toBe(ours.get(role));
      }
    },
  );

  it('writes no colour of the page outside of its roles', async () => {
    const style = (await readStyle(null))
      .replaceAll(/--status-[\w-]+: [^;]*;/g, '')
      .replaceAll(/url\("data:[^"]*"\)/g, '');
    // What is black there is a mask: how much of a light is seen, not its colour.
    expect(new Set(style.match(/#[\da-f]{3,8}\b|\brgba?\([^)]*\)/g))).toEqual(new Set(['#000']));
    expect(statusBaseStyle).toContain('.button { ');

    const services = createStatusPageServices();
    const lists = Object.values(hubModels).map((createModel) => createModel());
    // A page with components, and those with a list of other status pages.
    for (const model of [createDowntimeModel(), ...lists]) {
      const { files: _, ...keys } = await services.assets.createAssets(model.page);
      const assets = { ...keys, scriptKey: null };
      const page = services.frontPage.renderFrontPage(model, assets).toString();
      // Our own mark keeps its colours, in our own line.
      const ownPage = page.replace(/<a class="powered-by".*?<\/a>/s, '');
      expect(ownPage).not.toMatch(/(?:fill|stroke|color)="?:?#|style=/);
    }
  });

  it('hides the line on the page and in mail', async () => {
    const services = createStatusPageServices();
    const model = createDowntimeModel();
    const { files: _, ...keys } = await services.assets.createAssets(model.page);
    const draw = (isPoweredByHidden: boolean): string =>
      services.frontPage
        .renderFrontPage(
          { ...model, page: { ...model.page, isPoweredByHidden } },
          { ...keys, scriptKey: null },
        )
        .toString();

    expect(draw(false)).toContain('Powered by stainlex');
    expect(draw(true)).not.toMatch(/powered|stainlex\.dev|viewBox="217 241/i);
    // The approved mails never had the line, so there is nothing to hide in them.
    for (const html of composeAll(null)) expect(html).not.toMatch(/powered|stainlex/i);
  });
});
