import { describe, expect, it } from 'vitest';

import { darkMailPalette, lightMailPalette } from '../constants/mail-palettes.constant.js';
import { neutralRoles } from '../constants/neutral-roles.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import { measureContrast, toChannels } from './accent-colour.function.js';
import { listBrandNeutrals } from './brand-neutral.function.js';
import { resolveMailPalette } from './mail-palette.function.js';

const brands = ['#1f4fd6', '#d4002a', '#fff3a0', '#000000', '#ffffff', '#808080', '#ff00ff'];
const themes = [PageTheme.light, PageTheme.dark] as const;

/** @returns the neutrals of a page by their role. */
function readNeutrals(
  accentColour: string | null,
  theme: (typeof themes)[number],
): Map<string, string> {
  const neutrals = listBrandNeutrals(accentColour, theme);
  expect(neutrals).toHaveLength(neutralRoles.grounds.length + neutralRoles.inks.length);
  return new Map(neutrals);
}

describe('the neutrals of a team with a colour (F50, task 1798)', () => {
  it.each(brands)('can be told apart with %s at least as well as with ours', (brand) => {
    for (const theme of themes) {
      const [ours, theirs] = [readNeutrals(null, theme), readNeutrals(brand, theme)];
      for (const ink of neutralRoles.inks) {
        for (const ground of neutralRoles.grounds.filter((name) => name !== 'on-accent')) {
          const [own = '', other = ''] = [ours.get(ink), ours.get(ground)];
          const [ownNew = '', otherNew = ''] = [theirs.get(ink), theirs.get(ground)];
          expect(
            measureContrast(ownNew, otherNew),
            `${theme} ${ink} on ${ground}`,
          ).toBeGreaterThanOrEqual(measureContrast(own, other));
        }
      }
    }
  });

  it.each(brands)('leave the marks of the states as easy to see, with %s', (brand) => {
    for (const theme of themes) {
      const { tones } = resolveMailPalette(null, theme);
      const [ours, theirs] = [readNeutrals(null, theme), readNeutrals(brand, theme)];
      expect(resolveMailPalette(brand, theme).tones).toEqual(tones);
      for (const tone of Object.values(tones)) {
        for (const ground of ['surface', 'panel', 'inset']) {
          expect(measureContrast(tone, theirs.get(ground) ?? '')).toBeGreaterThanOrEqual(
            measureContrast(tone, ours.get(ground) ?? ''),
          );
        }
      }
    }
  });

  it.each(['#000000', '#ffffff', '#808080'])(
    'are plain greys with %s, which has no hue',
    (brand) => {
      for (const theme of themes) {
        for (const colour of readNeutrals(brand, theme).values()) {
          expect(new Set(toChannels(colour)).size, colour).toBe(1);
        }
      }
    },
  );

  it('lean to the hue of the brand, and stay as light as they were', () => {
    for (const theme of themes) {
      const ours = readNeutrals(null, theme);
      for (const [role, colour] of readNeutrals('#d4002a', theme)) {
        const [red = 0, green = 0, blue = 0] = toChannels(colour);
        if (ours.get(role) !== '#ffffff') expect(red, role).toBeGreaterThan(Math.max(green, blue));
        expect(measureContrast(colour, ours.get(role) ?? ''), role).toBeLessThan(1.06);
      }
    }
  });

  it('are the same in a mail as on the page', () => {
    const roles = [
      ...([
        ['surface', 'surface'],
        ['panel', 'panel'],
        ['inset', 'inset'],
        ['line', 'line'],
      ] as const),
      ...([
        ['lineStrong', 'line-strong'],
        ['text', 'text'],
      ] as const),
      ...([
        ['soft', 'text-soft'],
        ['muted', 'text-muted'],
      ] as const),
    ];
    for (const brand of [null, ...brands]) {
      for (const theme of themes) {
        const palette = resolveMailPalette(brand, theme);
        const page = readNeutrals(brand, theme);
        for (const [mail, role] of roles) expect(palette[mail], role).toBe(page.get(role));
      }
    }
    expect(resolveMailPalette(null, PageTheme.light)).toBe(lightMailPalette);
    expect(resolveMailPalette(null, PageTheme.dark)).toBe(darkMailPalette);
  });
});
