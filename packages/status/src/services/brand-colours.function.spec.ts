import { describe, expect, it } from 'vitest';

import { PageTheme } from '../enums/page-theme.enum.js';
import {
  leastTextContrast,
  measureAccentContrast,
  measureContrast,
} from './accent-colour.function.js';
import { resolveBrandColours } from './brand-colours.function.js';

const themes = [PageTheme.light, PageTheme.dark] as const;

/** Colours from every corner: what is pale, dark, loud, grey, or one of our own states. */
const brands = [
  ...['#1f4fd6', '#d4002a', '#fff3a0', '#000000', '#ffffff', '#808080', '#767676'],
  ...['#b3261e', '#0c7552', '#ff00ff', '#ff7a00', '#0000ff', '#00ff00', '#101a5c'],
];

describe('the colours that follow from the one of a team (F50, task 1798)', () => {
  it('has one button on both themes, in the very colour of the brand', () => {
    for (const brand of ['#1f4fd6', '#d4002a', '#fff3a0', '#000000']) {
      for (const theme of themes) expect(resolveBrandColours(brand, theme)?.button).toBe(brand);
    }
  });

  it.each(brands)('can be read everywhere with %s', (brand) => {
    for (const theme of themes) {
      const colours = resolveBrandColours(brand, theme);
      if (colours === null) throw new Error('no colours');
      const { accent, button, buttonHover, buttonLine, onButton } = colours;

      expect(measureAccentContrast(accent, theme)).toBeGreaterThanOrEqual(leastTextContrast);
      expect(measureContrast(button, onButton)).toBeGreaterThanOrEqual(leastTextContrast);
      expect(measureContrast(buttonHover, onButton)).toBeGreaterThanOrEqual(leastTextContrast);
      expect(buttonHover).not.toBe(button);
      expect(measureAccentContrast(buttonLine, theme)).toBeGreaterThanOrEqual(3);
    }
  });

  it('has none for a page without a colour, and none for a text that is no colour', () => {
    expect(resolveBrandColours(null, PageTheme.light)).toBeNull();
    expect(resolveBrandColours('red; } body { display: none', PageTheme.dark)).toBeNull();
  });
});
