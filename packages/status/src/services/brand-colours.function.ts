import type { FixedPageTheme } from '../constants/accent-backgrounds.constant.js';
import { darkMailPalette, lightMailPalette } from '../constants/mail-palettes.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import type { IBrandColours } from '../interfaces/i-brand-colours.js';
import {
  isColourText,
  leastTextContrast,
  measureAccentContrast,
  measureContrast,
  mixColours,
  resolveReadableAccent,
} from './accent-colour.function.js';
import { tintNeutral } from './brand-neutral.function.js';

const white = '#ffffff';
const black = '#000000';

/** The least contrast of a control with what is around it, by WCAG 2.2 AA. */
const leastControlContrast = 3;

/** How much another colour the button takes under a mouse, in percent. */
const hoverPercent = 14;

/**
 * Derives every colour a reader sees from the one that the team has set (F50, task 1798). **This is the only place that says
 * which:** the public page, the emails and the pages to confirm, change and leave all ask here.
 *
 * @remarks
 * The colours of the states are not among them. They carry a meaning, and a page of a red brand must not look like an outage.
 *
 * @param accentColour - the team's colour; `null` for a page in ours.
 * @param theme - the theme it is for.
 * @returns the colours; `null` for ours, and for a text that is no colour.
 */
export function resolveBrandColours(
  accentColour: string | null,
  theme: FixedPageTheme,
): IBrandColours | null {
  if (accentColour === null || !isColourText(accentColour)) return null;
  const accent = resolveReadableAccent(accentColour, theme);
  const { button, onButton } = resolveButton(accentColour);
  const isSeen = measureAccentContrast(button, theme) >= leastControlContrast;
  return {
    ...{ accent, button, onButton },
    buttonHover: resolveHover(button, onButton),
    buttonLine: isSeen ? button : accent,
  };
}

/** @returns the button in the team's colour with the text that is easier to read; a few colours in the middle get a little darker. */
function resolveButton(colour: string): Pick<IBrandColours, 'button' | 'onButton'> {
  const light = lightMailPalette.onButton;
  const dark = tintNeutral(darkMailPalette.onButton, colour, PageTheme.dark, 'grounds');
  for (let percent = 0; percent < 100; percent += 1) {
    const button = mixColours(colour, black, percent);
    const onButton = measureContrast(button, light) >= measureContrast(button, dark) ? light : dark;
    if (measureContrast(button, onButton) >= leastTextContrast) return { button, onButton };
  }
  return { button: black, onButton: light };
}

/** @returns the button a little nearer to its text; or farther from it, where the text could not be read otherwise. */
function resolveHover(button: string, onButton: string): string {
  const nearer = mixColours(button, onButton, hoverPercent);
  if (measureContrast(nearer, onButton) >= leastTextContrast) return nearer;
  return mixColours(button, onButton === white ? black : white, hoverPercent);
}
