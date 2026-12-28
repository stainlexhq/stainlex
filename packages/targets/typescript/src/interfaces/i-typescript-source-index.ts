import type { IGeneratedDeclaration, IGeneratedMethod } from '@stainlex/writer-kit';

/**
 * The declarations of an SDK's TypeScript source, read back (F45, M20 task 1570).
 */
export interface ITypeScriptSourceIndex {
  /** Each named type, by its file and its name with the namespaces that hold it. */
  declarations: ReadonlyMap<string, ReadonlyMap<string, IGeneratedDeclaration>>;
  /** Each class's methods, by the file and `<class>.<method>`. */
  methods: ReadonlyMap<string, ReadonlyMap<string, IGeneratedMethod>>;
}
