import type { FixedPageTheme } from '../constants/accent-backgrounds.constant.js';
import { darkMailPalette, lightMailPalette } from '../constants/mail-palettes.constant.js';
import { PageTheme } from '../enums/page-theme.enum.js';
import type { IMailPalette } from '../interfaces/i-mail-palette.js';
import { resolveBrandColours } from './brand-colours.function.js';
import { type NeutralKind, tintNeutral } from './brand-neutral.function.js';

/**
 * Finds the colours of a mail (F50, task 1798): the approved ones, or those that follow from the team's own colour.
 *
 * @param accentColour - the team's colour; `null` for a page in ours.
 * @param theme - the theme it is for.
 * @returns the colours. The marks of the states are the same for everybody.
 */
export function resolveMailPalette(
  accentColour: string | null,
  theme: FixedPageTheme,
): IMailPalette {
  const ours = theme === PageTheme.dark ? darkMailPalette : lightMailPalette;
  const brand = resolveBrandColours(accentColour, theme);
  if (accentColour === null || brand === null) return ours;
  const tint = (neutral: string, kind: NeutralKind): string =>
    tintNeutral(neutral, accentColour, theme, kind);
  const { accent, button, buttonLine, onButton } = brand;
  return {
    surface: tint(ours.surface, 'grounds'),
    panel: tint(ours.panel, 'grounds'),
    inset: tint(ours.inset, 'grounds'),
    line: tint(ours.line, 'inks'),
    lineStrong: tint(ours.lineStrong, 'inks'),
    text: tint(ours.text, 'inks'),
    soft: tint(ours.soft, 'inks'),
    muted: tint(ours.muted, 'inks'),
    ...{ accent, button, buttonLine, onButton },
    tones: ours.tones,
  };
}
