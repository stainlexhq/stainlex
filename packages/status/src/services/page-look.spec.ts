import { describe, expect, it } from 'vitest';

import { accentBackgrounds } from '../constants/accent-backgrounds.constant.js';
import { statusBaseStyle } from '../constants/base-style.constant.js';
import { ImageKind } from '../enums/image-kind.enum.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import type { PageBrand } from '../interfaces/i-page-brand.js';
import { createStatusPageServices } from '../status-page.module.js';
import { createGoodDayModel } from '../test-support/front-page-models.spec-support.js';
import { measureAccentContrast, resolveReadableAccent } from './accent-colour.function.js';
import { renderBrand, renderLetterIcon } from './brand.function.js';
import { ImageKindService } from './image-kind.service.js';

const brand: PageBrand = {
  name: 'Larkmoor',
  theme: PageTheme.auto,
  accentColour: null,
  logoKey: 'assets/a.png',
  darkLogoKey: 'assets/b.png',
  isNameInLogo: false,
  faviconKey: null,
};

/** @returns the addresses of the images in a brand. */
function readImages(fields: Partial<PageBrand>): string[] {
  const markup = renderBrand({ ...brand, ...fields }, 'Larkmoor', (key) => `/${key}`).toString();
  return [...markup.matchAll(/(?:src|srcset)="([^"]+)"/g)].map(([, address = '']) => address);
}

describe('the look of the page (F50, task 1753)', () => {
  it('picks the logo for the theme, and lets the device pick where the theme does', () => {
    expect(readImages({ theme: PageTheme.light })).toEqual(['/assets/a.png']);
    expect(readImages({ theme: PageTheme.dark })).toEqual(['/assets/b.png']);
    expect(readImages({})).toEqual(['/assets/b.png', '/assets/a.png']);
    expect(readImages({ darkLogoKey: null })).toEqual(['/assets/a.png']);
    expect(readImages({ logoKey: null, darkLogoKey: null })).toEqual([]);
  });

  it('has our mark in the "Powered by" line alone', async () => {
    const model = createGoodDayModel();
    const { assets, frontPage } = createStatusPageServices();
    const { files, ...keys } = await assets.createAssets(model.page);
    const page = frontPage.renderFrontPage(model, { ...keys, scriptKey: null }).toString();

    expect(page.match(/viewBox="217 241 540 540"/g)).toHaveLength(1);
    expect(page).toMatch(/class="powered-by"[^>]*><svg viewBox="217 241/);
    const icon = new TextDecoder().decode(files.find(({ key }) => key === keys.iconKey)?.body);
    expect(icon).toBe(renderLetterIcon('Larkmoor', null).toString());
  });

  it('writes one letter into the icon, and nothing a name could smuggle in', () => {
    expect(renderLetterIcon('<ärger>', null).toString()).toContain('>Ä</text>');
    expect(renderLetterIcon('<&>', null).toString()).toContain('middle"></text>');
  });

  it('finds the nearest shade that can be read, and leaves a good colour alone', () => {
    expect(resolveReadableAccent('#0c7552', PageTheme.light)).toBe('#0c7552');
    expect(resolveReadableAccent('#34c38f', PageTheme.dark)).toBe('#34c38f');
    for (const colour of ['#000000', '#ffffff', '#1a1a80', '#808080', '#ffe600']) {
      for (const theme of [PageTheme.light, PageTheme.dark] as const) {
        const shade = resolveReadableAccent(colour, theme);
        expect(measureAccentContrast(shade, theme)).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('measures against the backgrounds the style has', () => {
    const { dark, light } = accentBackgrounds;
    ['surface', 'panel'].forEach((name, index) => {
      expect(statusBaseStyle).toContain(
        `--status-${name}: light-dark(${light[index] ?? ''}, ${dark[index] ?? ''});`,
      );
    });
    expect(statusBaseStyle).toContain(`--status-inset: light-dark(${light[2] ?? ''}, `);
  });

  it('knows an image by its bytes', () => {
    const kinds = new ImageKindService();
    const ascii = (text: string): number[] => [...new TextEncoder().encode(text)];
    const resolve = (bytes: number[]): ImageKind | null =>
      kinds.resolveKind(Uint8Array.from(bytes));
    const pngStart = [0x89, ...ascii('PNG\r\n\u001a\n')];

    expect(resolve([...pngStart, 0, 0, 0, 13, ...ascii('IHDR')])).toBe(ImageKind.png);
    expect(resolve(pngStart)).toBeNull();
    expect(resolve([0xff, 0xd8, 0xff, 0xe0])).toBe(ImageKind.jpeg);
    expect(resolve([...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WEBPVP8L')])).toBe(ImageKind.webp);
    expect(resolve([...ascii('RIFF'), 1, 2, 3, 4, ...ascii('WAVEfmt ')])).toBeNull();
    expect(resolve([0, 0, 1, 0, 1, 0, ...Array<number>(17).fill(0)])).toBe(ImageKind.icon);
    expect(resolve([0, 0, 1, 0, 0, 0, 0])).toBeNull();
    expect(resolve([0, 0, 1, 0, 9, 0, 0])).toBeNull();
    for (const text of ['GIF89a', '%PDF-1.7', '<html>', '']) {
      expect(resolve(ascii(text))).toBeNull();
    }
    expect(kinds.isSvg(Uint8Array.from(ascii('<!-- x --><SVG xmlns="…">')))).toBe(true);
    expect(kinds.isSvg(Uint8Array.from(ascii('GIF89a')))).toBe(false);
  });
});
