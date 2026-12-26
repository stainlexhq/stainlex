import type { IMethodModel, IResourceModel, ISdkModel } from '@stainlex/sdk-model';
import type { ILocatedResourceMethod } from '@stainlex/writer-kit';

/** Joins the names that reach a method into one key. */
const toKey = (resourcePath: readonly string[], name: string): string =>
  [...resourcePath, name].join('.');

/** Lists the methods of resources and of those below them, each with its key. */
function listMethodEntries(
  resources: readonly IResourceModel[],
  parentPath: readonly string[],
): Array<[string, IMethodModel]> {
  return resources.flatMap((resource) => {
    const path = [...parentPath, resource.name];
    return [
      ...resource.methods.map((method): [string, IMethodModel] => [
        toKey(path, method.name),
        method,
      ]),
      ...listMethodEntries(resource.subresources, path),
    ];
  });
}

/**
 * Finds methods as one target's model has them: a method the target leaves out says so there alone (R80).
 *
 * @param targetModel - the model the target writes.
 * @returns gives the target's copy of a method of the SDK model; `null` when the target's model has none.
 */
export function createTargetMethodFinder(
  targetModel: ISdkModel,
): (located: ILocatedResourceMethod) => ILocatedResourceMethod | null {
  const methods = new Map([
    ...targetModel.client.methods.map((method): [string, IMethodModel] => [
      toKey([], method.name),
      method,
    ]),
    ...listMethodEntries(targetModel.resources, []),
  ]);
  return ({ resourcePath, method: { name } }) => {
    const method = methods.get(toKey(resourcePath, name));
    return method === undefined ? null : { resourcePath, method };
  };
}
