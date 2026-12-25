/**
 * The base of one per-language declaration: `decls[<language>][<stainlessPath>]` (F45, D172, E-18).
 *
 * @remarks
 * Each `ISdkJsonDeclarationWriter` extends it with its language's node set (M20 task 1570). docs-search
 * reads `qualified` when a declaration has one (docs-platform
 * `packages/docs-search/src/indexer.ts:89,148@5ae2b1f`), so the base declares it optional, and the
 * docs-search projection (task 719) reads a method's call from it.
 */
export interface ISdkJsonDeclaration {
  /** The node kind, for example `http_method`. */
  kind: string;
  /** The path it is keyed by, as `ISdkJsonMethod.stainlessPath`. */
  stainlessPath: string;
  /** The call as the language writes it, for example `client.accounts.create`; absent for a model. */
  qualified?: string;
}
