import { type IModelDefinition, sharedResourceName } from '@stainlex/sdk-model';

import type { IResourceLocation } from '../interfaces/i-resource-location.js';
import { sharedNamespaceName } from './reserved-type-names.constant.js';
import { toModuleAlias } from './resource-file-paths.constant.js';

/**
 * Finds the module namespace each model named like a written resource class is written through: the
 * file that declares the class cannot import such a model by name, so every file names it
 * `<namespace>.<name>`. The one rule both the writer's scopes (`TypePositionService`) and the
 * unwritable-shape finder (`ClientMemberShapeService`) read.
 *
 * - A `$shared` model named like any written resource class: `Shared.<name>` (F21; U-54).
 * - A resource's model named like the class of one of its sub-resources: the resource's module, as
 *   hypeman-ts writes `InstancesAPI.SnapshotSchedule` in `instances/snapshot-schedule.ts:4,36`
 *   (H-M7 7).
 *
 * @param models - the SDK model's declared models.
 * @param locations - every written resource.
 * @returns each such model's namespace, by model name, in model order.
 */
export function mapModelNamespaces(
  models: readonly IModelDefinition[],
  locations: readonly IResourceLocation[],
): ReadonlyMap<string, string> {
  const namespaces = new Map<string, string>();
  for (const { name, resourcePath } of models) {
    const sameNamed = locations.filter(({ className }) => className === name);
    const ownPath = resourcePath.join('.');
    const owner = locations.find(({ names }) => names.join('.') === ownPath);
    const isNamedLikeChild = sameNamed.some(
      ({ names }) => names.slice(0, -1).join('.') === ownPath,
    );
    if (resourcePath[0] === sharedResourceName && sameNamed.length > 0) {
      namespaces.set(name, sharedNamespaceName);
    } else if (owner !== undefined && isNamedLikeChild) {
      namespaces.set(name, toModuleAlias(owner.className));
    }
  }
  return namespaces;
}
