/**
 * The npm packages a generated docs site (F45) installs, each an exact version.
 *
 * @remarks
 * `overrides` pins a transitive package the install would otherwise float: pnpm applies it to the whole
 * tree, so the committed seed lockfile and a user's site resolve alike.
 */
export interface IDocsSiteDependencies {
  /** The Astro framework version, exact. */
  readonly astro: string;
  /** The `@astrojs/starlight` version, exact. */
  readonly starlight: string;
  /** Transitive packages pinned for the whole install, name to exact version. */
  readonly overrides: Readonly<Record<string, string>>;
}
