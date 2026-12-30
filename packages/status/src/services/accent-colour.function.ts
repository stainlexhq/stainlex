import {
  accentBackgrounds,
  type FixedPageTheme,
} from '../constants/accent-backgrounds.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';

/** The least contrast of text, by WCAG 2.2 AA (F50, look §10). */
export const leastTextContrast = 4.5;

/** How finely the nearest readable shade is looked for. */
const shadeSteps = 100;

/** An accent colour as the settings save it. Anything else could be a rule of its own in the stylesheet. */
const colourText = /^#[\da-f]{6}$/i;

/**
 * @param text - what somebody typed or saved.
 * @returns whether it is a colour like `#3b2fb8`.
 */
export function isColourText(text: string): boolean {
  return colourText.test(text);
}

/**
 * Measures how well a colour can be read as a link.
 *
 * @param colour - the colour, `#rrggbb`.
 * @param theme - the theme of the page.
 * @returns its contrast with the background it is hardest to read on, from 1 to 21.
 */
export function measureAccentContrast(colour: string, theme: FixedPageTheme): number {
  const luminance = toLuminance(toChannels(colour));
  const contrasts = accentBackgrounds[theme].map((background) => {
    const other = toLuminance(toChannels(background));
    return (Math.max(luminance, other) + 0.05) / (Math.min(luminance, other) + 0.05);
  });
  return Math.min(...contrasts);
}

/**
 * Finds the shade of a colour that can be read as a link: the colour itself, or the first one that can on the way to white
 * on a dark page and to black on a light one.
 *
 * @param colour - the colour, `#rrggbb`.
 * @param theme - the theme of the page.
 * @returns the shade, `#rrggbb`.
 */
export function resolveReadableAccent(colour: string, theme: FixedPageTheme): string {
  const end = theme === PageTheme.dark ? 255 : 0;
  const channels = toChannels(colour);
  for (let step = 0; step < shadeSteps; step += 1) {
    const shade = toColour(
      channels.map((channel) => channel + ((end - channel) * step) / shadeSteps),
    );
    if (measureAccentContrast(shade, theme) >= leastTextContrast) return shade;
  }
  return toColour([end, end, end]);
}

/** @returns red, green and blue of a colour like `#3b2fb8`, from 0 to 255. */
export function toChannels(colour: string): number[] {
  return [1, 3, 5].map((start) => Number.parseInt(colour.slice(start, start + 2), 16));
}

/** @returns the colour as text. */
function toColour(channels: readonly number[]): string {
  const digits = channels.map((channel) => Math.round(channel).toString(16).padStart(2, '0'));
  return `#${digits.join('')}`;
}

/** @returns the relative luminance of red, green and blue, as WCAG 2.2 defines it. */
export function toLuminance(channels: readonly number[]): number {
  const [red = 0, green = 0, blue = 0] = channels.map((channel) => {
    const share = channel / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}
