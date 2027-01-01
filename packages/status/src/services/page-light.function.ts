import {
  accentBackgrounds,
  type FixedPageTheme,
} from '../constants/accent-backgrounds.constant.js';
import { pageLights } from '../constants/page-lights.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import type { IPageLight } from '../interfaces/i-page-light.js';
import { tintNeutral } from './brand-neutral.function.js';
import { resolveReadableAccent, toChannels, toLuminance } from './accent-colour.function.js';

/** How finely the strength is looked for. */
const alphaSteps = 1000;

/**
 * Measures how bright the page is under a light.
 *
 * @param light - the light.
 * @param theme - the theme of the page.
 * @param surface - what it lies on, `#rrggbb`; our own background when it is left out.
 * @returns the relative luminance where the light is strongest, as WCAG 2.2 defines it.
 */
export function measureLitLuminance(
  { colour, alpha }: IPageLight,
  theme: FixedPageTheme,
  surface = accentBackgrounds[theme][0] ?? '',
): number {
  const ground = toChannels(surface);
  return toLuminance(
    toChannels(colour).map(
      (channel, index) => channel * alpha + (ground[index] ?? 0) * (1 - alpha),
    ),
  );
}

/**
 * Turns one of our green lights into the team's accent colour (F50, look guide §11).
 *
 * @param accentColour - the accent colour, `#rrggbb`.
 * @param theme - the theme of the page.
 * @param name - which light.
 * @returns the light. It makes the page of the team as bright, or as dark, as the green one makes ours, and never more. Contrast depends on
 *   brightness alone, so every text on it can be read as well as before, whatever the accent.
 */
export function resolveAccentLight(
  accentColour: string,
  theme: FixedPageTheme,
  name: keyof (typeof pageLights)[FixedPageTheme],
): IPageLight {
  const green = pageLights[theme][name];
  const colour = resolveReadableAccent(accentColour, theme);
  const [ours = ''] = accentBackgrounds[theme];
  const surface = tintNeutral(ours, accentColour, theme, 'grounds');
  const limit = measureLitLuminance(green, theme);
  const direction = theme === PageTheme.dark ? 1 : -1;
  let step = 0;
  while (
    step < alphaSteps &&
    (measureLitLuminance({ colour, alpha: (step + 1) / alphaSteps }, theme, surface) - limit) *
      direction <=
      0
  ) {
    step += 1;
  }
  return { colour, alpha: step / alphaSteps };
}
