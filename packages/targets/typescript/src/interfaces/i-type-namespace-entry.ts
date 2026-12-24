/**
 * One path a declared type is reached at in the written SDK: the type's name under one namespace
 * (`Acme.Pets` + `Pet`), as the surface-positions sidecar records it.
 */
export interface ITypeNamespaceEntry {
  /** The type's name. */
  name: string;
  /** The namespace it is reached under, outermost first, the client class at its root. */
  namespace: readonly string[];
}
