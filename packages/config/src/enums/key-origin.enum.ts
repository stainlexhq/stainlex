/**
 * Where a documented config key comes from.
 *
 * @remarks
 * Declared by the owning feature page's front-matter: `stainless_keys` give `stainless`, `stainlex_keys`
 * give `stainlex` (design D181). A key has exactly one origin, because a stainlex key equal to a Stainless
 * key fails the generator.
 */
export enum KeyOrigin {
  /** A documented `stainless.yml` key, read as Stainless defines it. */
  stainless = 'stainless',
  /** A key only stainlex honours, which Stainless does not define. */
  stainlex = 'stainlex',
}
