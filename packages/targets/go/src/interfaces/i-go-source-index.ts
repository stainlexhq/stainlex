import type { IGeneratedDeclaration, IGeneratedMethod } from '@stainlex/writer-kit';

/**
 * The declarations of an SDK's Go source, read back (F45, M20 task 1570).
 */
export interface IGoSourceIndex {
  /** Each package's types, by the package's directory (`''` for the root) and the name. */
  declarations: ReadonlyMap<string, ReadonlyMap<string, IGeneratedDeclaration>>;
  /** The root package's methods, by `<receiver type>.<method>`. */
  methods: ReadonlyMap<string, IGeneratedMethod>;
}
