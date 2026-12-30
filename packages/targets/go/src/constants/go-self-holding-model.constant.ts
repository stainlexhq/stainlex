import {
  type IModelDefinition,
  type IPropertyModel,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import { listRequestProperties, listResponseProperties } from './go-written-scope.constant.js';

/**
 * Lists the object models a struct field of a type holds by value: the model itself, or those of an
 * inline object's fields. A list and a map hold theirs behind a pointer of Go's own, and a union is no
 * object model.
 *
 * @param type - the field's type.
 * @param listProperties - the properties the side of the wire writes.
 * @returns the models' names.
 */
const listHeldModels = (
  type: TypeReference,
  listProperties: (properties: readonly IPropertyModel[]) => IPropertyModel[],
): string[] => {
  if (type.kind === TypeReferenceKind.model) {
    return [type.name];
  }
  return type.kind === TypeReferenceKind.object
    ? listProperties(type.properties).flatMap((property) =>
        listHeldModels(property.type, listProperties),
      )
    : [];
};

/** Whether an object model's struct holds itself by value, directly or through other structs. */
const holdsItself = (
  name: string,
  models: readonly IModelDefinition[],
  listProperties: (properties: readonly IPropertyModel[]) => IPropertyModel[],
): boolean => {
  const listHeld = (modelName: string): string[] => {
    const definition = models.find((candidate) => candidate.name === modelName);
    return definition?.nonObjectType === null
      ? listProperties(definition.properties).flatMap(({ type }) =>
          listHeldModels(type, listProperties),
        )
      : [];
  };
  const seen = new Set<string>();
  const pending = listHeld(name);
  for (let held = pending.pop(); held !== undefined; held = pending.pop()) {
    if (held === name) {
      return true;
    }
    if (!seen.has(held)) {
      seen.add(held);
      pending.push(...listHeld(held));
    }
  }
  return false;
};

/**
 * Writes the Go type of a field that is a declared model: a pointer to it when the model's struct holds
 * itself by value, as Go declares no struct of endless size (`invalid recursive type`), else the type as
 * it is. A model that holds itself only in a list or a map needs no pointer.
 *
 * @remarks
 * UNCONFIRMED: no Go pin shows a model that holds itself outside a list. Every field of such a model is
 * a pointer, whoever holds it, so its type does not depend on where the circle is entered.
 *
 * @param goType - the model's Go type on its side of the wire, or `null` when it is not written.
 * @param type - the field's type.
 * @param isParams - whether the field is in a request.
 * @param context - the SDK model.
 * @returns `*<goType>`, or the type as it is, `null` included.
 */
export const toModelFieldGoType = (
  goType: string | null,
  type: TypeReference,
  isParams: boolean,
  { model }: IGoTypeContext,
): string | null => {
  const listProperties = isParams ? listRequestProperties : listResponseProperties;
  const isPointer =
    goType !== null &&
    type.kind === TypeReferenceKind.model &&
    holdsItself(type.name, model.models, listProperties);
  return isPointer ? `*${goType}` : goType;
};
