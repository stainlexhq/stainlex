/**
 * The base of one per-language declaration: `decls[<language>][<path>]` (F45, D172, E-18).
 *
 * @remarks
 * Extended by `ISdkJsonMethodDeclaration` and `ISdkJsonTypeDeclaration` (M20 task 1570). docs-search
 * reads `qualified` when a declaration has one (docs-platform
 * `packages/docs-search/src/indexer.ts:89,148@5ae2b1f`), so the base declares it optional, and the
 * docs-search projection (task 719) reads a method's call from it.
 */
export interface ISdkJsonDeclaration {
  /** The node kind, for example `TSDeclFunction`. */
  kind: string;
  /**
   * The path it is keyed by: a method's `ISdkJsonMethod.stainlessPath`, a model's with
   * ` > (schema)` (docs-ui `components/sdk.tsx:617@5ae2b1f`), or a path below either.
   */
  stainlessPath: string;
  /** The call as the language writes it, for example `client.accounts.create`; absent for a model. */
  qualified?: string;
}
