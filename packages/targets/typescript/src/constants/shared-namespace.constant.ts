import { type IModelDefinition, sharedResourceName } from '@stainlex/sdk-model';

/**
 * Lists the `$shared` models named like a written resource class: the file that declares the class
 * cannot import such a model by name, so every file names it `Shared.<name>` (F21; U-54). The one
 * rule both the writer's scopes (`TypePositionService`) and the unwritable-shape finder
 * (`ClientMemberShapeService`) read.
 *
 * @param models - the SDK model's declared models.
 * @param classNames - the class name of every written resource.
 * @returns the model names, in model order.
 */
export function listSharedNamespaceModelNames(
  models: readonly IModelDefinition[],
  classNames: ReadonlySet<string>,
): ReadonlySet<string> {
  return new Set(
    models
      .filter(
        ({ name, resourcePath }) => resourcePath[0] === sharedResourceName && classNames.has(name),
      )
      .map(({ name }) => name),
  );
}
