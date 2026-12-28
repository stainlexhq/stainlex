import type { IDocsResource, IDocsSdkJson } from '../interfaces/i-docs-sdk-json.js';
import type { IModelLocation } from '../interfaces/i-model-location.js';

/**
 * Gives a model's section an id: `model-` and the name with everything but letters and digits as `-`, numbered when a
 * model of the same resource already has it.
 *
 * @param name - the model's name in the config.
 * @param taken - the ids of the resource's earlier models.
 * @returns the id.
 */
function toModelAnchor(name: string, taken: ReadonlySet<string>): string {
  const words = name.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
  const base = ['model', ...words].join('-');
  let anchor = base;
  for (let suffix = 2; taken.has(anchor); suffix += 1) {
    anchor = `${base}-${String(suffix)}`;
  }
  return anchor;
}

/**
 * Finds where the site shows each model, so a field typed by one can link to it.
 *
 * @param sdk - the SDK document.
 * @returns each model's place, by its `stainlessPath`, in resource order.
 */
export function locateModels(sdk: IDocsSdkJson): ReadonlyMap<string, IModelLocation> {
  const locations = new Map<string, IModelLocation>();
  const visit = (resource: IDocsResource, ancestors: readonly string[]): void => {
    const resourceNames = [...ancestors, resource.name];
    const taken = new Set<string>();
    for (const model of Object.values(resource.models)) {
      const anchor = toModelAnchor(model.name, taken);
      taken.add(anchor);
      locations.set(model.stainlessPath, { resourceNames, anchor });
    }
    Object.values(resource.subresources).forEach((subresource) =>
      visit(subresource, resourceNames),
    );
  };
  Object.values(sdk.resources).forEach((resource) => visit(resource, []));
  return locations;
}
