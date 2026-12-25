/** The docs site's target name: the key under `targets` in `stainlex.yml` (F45, D226). */
export const docsTarget = 'docs';

/**
 * The part of the docs site stainlex owns and replaces on every build (M20 D222): the rest of the
 * site is the user's Astro project, written once as scaffold files.
 */
export const docsOwnedPaths: readonly string[] = ['src/stainlex/'];
