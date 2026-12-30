/**
 * What a rename pass of `ModelRenameService` does to each name it meets: a declared model's name
 * (and the root of a nested name, which may be one), and every other type name the SDK model infers.
 */
export interface ITypeNameRenamer {
  /**
   * A declared model's new name, or the name itself. Also given the root of a nested name, which
   * is a declared model's name or a method's inferred params or response type name.
   *
   * @param name - the PascalCase name the SDK model holds.
   * @returns the name to write.
   */
  renameModelName(name: string): string;
  /**
   * An inferred type name's new spelling, or the name itself: a method's params, params base
   * and response type names, and each part of a nested name below its root.
   *
   * @param name - the PascalCase name the SDK model holds.
   * @returns the name to write.
   */
  renameInferredName(name: string): string;
  /**
   * Whether a renamed reference keeps the name it had (`IModelTypeReference.specModelName`), since it names another
   * model than the spec does, not the same one under a new name.
   */
  isSpecNameKept?: boolean;
}
