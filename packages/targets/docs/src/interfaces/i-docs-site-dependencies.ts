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
  /**
   * The packages the runtime converts guide pages to Markdown with, name to exact version: `unified`,
   * `rehype-parse`, `rehype-remark` and `remark-stringify` (M20 task 1550).
   */
  readonly guideConversion: Readonly<Record<string, string>>;
  /**
   * The packages the runtime renders the spec's descriptions to sanitised HTML with, name to exact version:
   * `remark-parse`, `remark-rehype`, `rehype-raw`, `rehype-sanitize` and `rehype-stringify` (M20 task 1549).
   */
  readonly descriptionRendering: Readonly<Record<string, string>>;
  /** Transitive packages pinned for the whole install, name to exact version. */
  readonly overrides: Readonly<Record<string, string>>;
}
