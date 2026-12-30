import { describe, expect, it } from 'vitest';

import type { FixedPageTheme } from '../constants/accent-backgrounds.constant.js';
import { statusBaseStyle } from '../constants/base-style.constant.js';
import { pageLights } from '../constants/page-lights.constant.js';
import { pageStyle } from '../constants/page-style.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import { toChannels, toLuminance } from './accent-colour.function.js';
import { listBrandNeutrals } from './brand-neutral.function.js';
import { measureLitLuminance, resolveAccentLight } from './page-light.function.js';

const themes = [PageTheme.light, PageTheme.dark] as const;

/** The lights that lie under whole texts, in both themes. A dot is smaller than a letter. */
const glows = themes.flatMap((theme) =>
  (['glow', 'glowInTrouble'] as const).map((name) => ({ theme, name })),
);

/** The colours of the headline and of what stands under it: `--status-text`, `-soft` and `-muted`. */
const textColours: Record<FixedPageTheme, readonly string[]> = {
  [PageTheme.light]: ['#0e1a14', '#33443b', '#51635a'],
  [PageTheme.dark]: ['#e8f2ec', '#b3c2b9', '#9aaba1'],
};

/** @returns the contrast of a text with a ground of this brightness. */
function measureContrast(text: string, ground: number): number {
  const own = toLuminance(toChannels(text));
  return (Math.max(own, ground) + 0.05) / (Math.min(own, ground) + 0.05);
}

describe("the light behind the headline in the team's colour (F50, look guide §11)", () => {
  it('knows the green lights as the style has them', () => {
    const lights = themes.flatMap((theme) => Object.values(pageLights[theme]));
    for (const { colour, alpha } of lights) {
      expect(`${statusBaseStyle}${pageStyle}`).toContain(
        `rgb(${toChannels(colour).join(' ')} / ${String(alpha)})`,
      );
    }
  });

  it.each(['#0f6a8b', '#ffd400', '#101a5c', '#808080', '#000000', '#ffffff', '#ff00ff'])(
    'shines in %s as strongly as in green, and every text on it can be read',
    (accent) => {
      for (const { theme, name } of glows) {
        const green = measureLitLuminance(pageLights[theme][name], theme);
        const neutrals = new Map(listBrandNeutrals(accent, theme));
        const surface = neutrals.get('surface');
        const light = resolveAccentLight(accent, theme, name);
        const lit = measureLitLuminance(light, theme, surface);

        expect(Math.abs(lit - green)).toBeLessThan(0.004);
        const roles = ['text', 'text-soft', 'text-muted'] as const;
        for (const [index, text] of textColours[theme].entries()) {
          const own = neutrals.get(roles[index] ?? 'text') ?? '';
          expect(measureContrast(own, lit)).toBeGreaterThanOrEqual(measureContrast(text, green));
          expect(measureContrast(own, lit)).toBeGreaterThanOrEqual(4.5);
        }
      }
    },
  );
});
