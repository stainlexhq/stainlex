import { PageTheme } from '../enums/page-theme.enum.js';
import { toChannels } from './accent-colour.function.js';
import { resolveBrandColours } from './brand-colours.function.js';
import { listBrandNeutrals } from './brand-neutral.function.js';
import { resolveAccentLight } from './page-light.function.js';

/** The primary button. It counts like one class, so that a rule in a team's own CSS still wins. */
const primaryButton = '.button:where(:not(.button-secondary, .button-quiet))';

/**
 * Writes the rules that put a page into the team's own colour, after `statusBaseStyle` (F50, look guide §11, task 1798): links, the
 * focus ring, the primary button, the light behind the headline, and the hue of the neutrals. The public page and the pages of the subscriber port load
 * the same.
 *
 * @param accentColour - the team's colour; `null` for ours.
 * @returns the rules; nothing for ours, and for a text that is no colour. The colours of the states stay, because they mean
 *   something. Each theme gets the shade in which a link can be read there, since no one colour is readable on both.
 */
export function writeBrandStyle(accentColour: string | null): string {
  const light = resolveBrandColours(accentColour, PageTheme.light);
  const dark = resolveBrandColours(accentColour, PageTheme.dark);
  if (accentColour === null || light === null || dark === null) return '';
  const accent = `light-dark(${light.accent}, ${dark.accent})`;
  const [lineOnLight, lineOnDark] = [light, dark].map(({ button, buttonLine }) =>
    buttonLine === button ? 'transparent' : buttonLine,
  );
  const darkNeutrals = new Map(listBrandNeutrals(accentColour, PageTheme.dark));
  const neutrals = listBrandNeutrals(accentColour, PageTheme.light).map(
    ([role, onLight]) =>
      `--status-${role}: light-dark(${onLight}, ${darkNeutrals.get(role) ?? ''});`,
  );
  return `
:root { --status-accent: ${accent}; --status-focus: ${accent}; --status-button: ${light.button}; --status-on-button: ${light.onButton}; --status-glow: ${writeLight(accentColour, 'glow')}; --status-dots: ${writeLight(accentColour, 'dots')}; }
:root { ${neutrals.join(' ')} }
.is-degraded, .is-partial, .is-major { --status-glow: ${writeLight(accentColour, 'glowInTrouble')}; }
${primaryButton} { border-color: light-dark(${lineOnLight ?? ''}, ${lineOnDark ?? ''}); }
${primaryButton}:hover { background: ${light.buttonHover}; }
`;
}

/** @returns one of the lights behind the headline, in both themes. */
function writeLight(accentColour: string, name: Parameters<typeof resolveAccentLight>[2]): string {
  const [onLight, onDark] = ([PageTheme.light, PageTheme.dark] as const).map((theme) => {
    const { colour, alpha } = resolveAccentLight(accentColour, theme, name);
    return `rgb(${toChannels(colour).join(' ')} / ${alpha})`;
  });
  return `light-dark(${onLight ?? ''}, ${onDark ?? ''})`;
}
