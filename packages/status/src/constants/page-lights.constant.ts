import { PageTheme } from '../enums/page-theme.enum.js';
import type { IPageLight } from '../interfaces/i-page-light.js';
import type { FixedPageTheme } from './accent-backgrounds.constant.js';

/**
 * The light and the dots behind the headline in our own green, as `--status-glow` and `--status-dots` of the shared style
 * have them. A team's accent colour shines as strongly as these.
 */
export const pageLights: Record<
  FixedPageTheme,
  Record<'glow' | 'glowInTrouble' | 'dots', IPageLight>
> = {
  [PageTheme.light]: {
    glow: { colour: '#0f9d6e', alpha: 0.12 },
    glowInTrouble: { colour: '#0f9d6e', alpha: 0.08 },
    dots: { colour: '#0f9d6e', alpha: 0.28 },
  },
  [PageTheme.dark]: {
    glow: { colour: '#0f9d6e', alpha: 0.24 },
    glowInTrouble: { colour: '#0f9d6e', alpha: 0.16 },
    dots: { colour: '#34c38f', alpha: 0.42 },
  },
};
