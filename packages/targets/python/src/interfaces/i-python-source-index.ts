import type { IGeneratedDeclaration, IGeneratedMethod } from '@stainlex/writer-kit';

/**
 * The declarations of an SDK's Python source, read back (F45, M20 task 1570).
 */
export interface IPythonSourceIndex {
  /** Each module's classes and type aliases, by the module's file and the name. */
  declarations: ReadonlyMap<string, ReadonlyMap<string, IGeneratedDeclaration>>;
  /**
   * The names each module imports a package module's class under another name as, by the module's file
   * and that name, each the class qualified by its module, such as `status.Status`.
   */
  importedNames: ReadonlyMap<string, ReadonlyMap<string, string>>;
  /** Each module's methods, by its file and `<class>.<method>`. */
  methods: ReadonlyMap<string, ReadonlyMap<string, IGeneratedMethod>>;
}
