/**
 * The docs settings SDKJSON carries (`docs`, F45, D172).
 *
 * @remarks
 * docs-ui builds its routes from `spec.docs?.languages ?? ['http']` (docs-platform
 * `packages/docs-ui/src/routing.ts:197,221@5ae2b1f`), so a forked Stainless docs site renders a
 * language only when it is listed here.
 */
export interface ISdkJsonDocs {
  /** The configured snippet languages, in the order their sources are given, then `http`. */
  languages: readonly string[];
}
