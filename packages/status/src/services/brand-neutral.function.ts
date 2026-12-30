import type { FixedPageTheme } from '../constants/accent-backgrounds.constant.js';
import { statusBaseStyle } from '../constants/base-style.constant.js';
import { neutralRoles } from '../constants/neutral-roles.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import {
  isColourText,
  toChannels,
  toColour,
  toLinear,
  toLuminance,
} from './accent-colour.function.js';

/** What a neutral does: something stands on it, or it stands on something. */
export type NeutralKind = keyof typeof neutralRoles;

/** The name of a neutral property, without its `--status-`. */
type NeutralRole = (typeof neutralRoles)[NeutralKind][number];

/** A brand with less colour than this is a grey, a black or a white, and gives no hue. */
const leastBrandChroma = 0.02;

/** How finely the lightness is looked for. */
const lightnessStep = 0.0005;

/** @returns light from 0 to 1 as red, green or blue of a screen, from 0 to 255. */
const toScreen = (linear: number): number => {
  const share = linear <= 0.0031308 ? linear * 12.92 : 1.055 * linear ** (1 / 2.4) - 0.055;
  return Math.min(255, Math.max(0, share * 255));
};

/** @returns lightness, and the two axes of colour, of the space Oklab (https://bottosson.github.io/posts/oklab/). */
function toOklab(colour: string): readonly [number, number, number] {
  const [red = 0, green = 0, blue = 0] = toChannels(colour).map(toLinear);
  const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const middle = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  return [
    0.2104542553 * long + 0.793617785 * middle - 0.0040720468 * short,
    1.9779984951 * long - 2.428592205 * middle + 0.4505937099 * short,
    0.0259040371 * long + 0.7827717662 * middle - 0.808675766 * short,
  ];
}

/** @returns the colour of a place in Oklab, `#rrggbb`. */
function fromOklab(lightness: number, first: number, second: number): string {
  const long = (lightness + 0.3963377774 * first + 0.2158037573 * second) ** 3;
  const middle = (lightness - 0.1055613458 * first - 0.0638541728 * second) ** 3;
  const short = (lightness - 0.0894841775 * first - 1.291485548 * second) ** 3;
  return toColour(
    [
      4.0767416621 * long - 3.3077115913 * middle + 0.2309699292 * short,
      -1.2684380046 * long + 2.6097574011 * middle - 0.3413193965 * short,
      -0.0041960863 * long - 0.7034186147 * middle + 1.707614701 * short,
    ].map(toScreen),
  );
}

/**
 * Gives one of our neutrals the hue of a team's colour (F50, look guide §11, task 1798). Ours lean to our green, which would be left
 * of our brand on the page of another.
 *
 * @remarks
 * It stays as light as it is and gets no more colour than it has. What is left is rounding, and that always goes away from the
 * other kind: a ground gets no nearer to its text, and a text no nearer to its ground. So every contrast is at least what it
 * was approved with.
 *
 * @param neutral - our neutral, `#rrggbb`.
 * @param accentColour - the team's colour, `#rrggbb`.
 * @param theme - the theme the neutral is of.
 * @param kind - what the neutral does.
 * @returns the neutral of the team; a plain grey for a brand that has no hue.
 */
export function tintNeutral(
  neutral: string,
  accentColour: string,
  theme: FixedPageTheme,
  kind: NeutralKind,
): string {
  const [ownLightness, ownFirst, ownSecond] = toOklab(neutral);
  const [, brandFirst, brandSecond] = toOklab(accentColour);
  const brandChroma = Math.hypot(brandFirst, brandSecond);
  const share = brandChroma < leastBrandChroma ? 0 : Math.hypot(ownFirst, ownSecond) / brandChroma;
  const direction = (theme === PageTheme.light) === (kind === 'grounds') ? 1 : -1;
  const own = toLuminance(toChannels(neutral));
  for (let lightness = ownLightness; ; lightness += direction * lightnessStep) {
    const colour = fromOklab(lightness, brandFirst * share, brandSecond * share);
    if ((toLuminance(toChannels(colour)) - own) * direction >= 0) return colour;
    if (lightness < 0 || lightness > 1) return neutral;
  }
}

/**
 * Lists the neutrals of the page in one theme.
 *
 * @param accentColour - the team's colour; `null` for ours.
 * @param theme - the theme.
 * @returns the name of each property without its `--status-`, and its colour. Ours are those of `statusBaseStyle`.
 */
export function listBrandNeutrals(
  accentColour: string | null,
  theme: FixedPageTheme,
): Array<[role: NeutralRole, colour: string]> {
  return (['grounds', 'inks'] as const).flatMap((kind) =>
    neutralRoles[kind].map((role): [NeutralRole, string] => {
      const ours = readOwnNeutral(role, theme);
      return accentColour === null || !isColourText(accentColour)
        ? [role, ours]
        : [role, tintNeutral(ours, accentColour, theme, kind)];
    }),
  );
}

/** @returns the colour that the shared style has for a property in one theme. */
function readOwnNeutral(role: NeutralRole, theme: FixedPageTheme): string {
  const pattern = new RegExp(`--status-${role}: light-dark\\((#[\\da-f]{6}), (#[\\da-f]{6})\\)`);
  const [, light = '', dark = ''] = pattern.exec(statusBaseStyle) ?? [];
  return theme === PageTheme.dark ? dark : light;
}
