import { type IJsonObject, isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';

import { listComposedBodyFields } from '../constants/composed-body.constant.js';
import { isParamsField } from '../constants/parameter-presence.constant.js';
import { isSpreadBody } from '../constants/whole-body-placement.constant.js';
import { ModelWireUse } from '../enums/model-wire-use.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { IObjectFieldSource } from '../interfaces/i-object-field-source.js';
import type { IReadOnlyExampleField } from '../interfaces/i-read-only-example-field.js';
import type { IReadOnlyStripOutcome } from '../interfaces/i-read-only-strip-outcome.js';
import type { IReadOnlyStripWalk } from '../interfaces/i-read-only-strip-walk.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';

/**
 * Takes the read-only fields, and those no object declares, out of a README example's params, so the example
 * calls the method with only what its request type takes (F34, TS-2).
 *
 * @remarks
 * A model used on both sides of the wire (`ModelWireUse.both`) is written as `X` for what the API
 * returns and `XParam` for what a caller sends, and `XParam` has no read-only field, so an example
 * that sets one would not compile. A model used on one side keeps its one type, read-only fields
 * included, so its example is left as written. The walk follows params fields typed as a model, or
 * an array of one, and the fields of the models a body composes, through their properties to any
 * depth; a union and a body spread into its variants are left as written. An unknown field is found in an
 * inline object too, and only in an object whose every field is declared (`isFullyDeclared`).
 */
export class ReadmeReadOnlyService {
  /**
   * Removes the read-only fields from the params of an example of a method.
   *
   * @param method - the method the example calls.
   * @param params - the example's params, by wire name.
   * @param models - every declared model.
   * @returns the params without the read-only fields, and the fields removed.
   */
  stripReadOnlyFields(
    method: IMethodModel,
    params: IJsonObject,
    models: readonly IModelDefinition[],
  ): IReadOnlyStripOutcome {
    const dropped: IReadOnlyExampleField[] = [];
    const composedFields = listComposedBodyFields(method, models);
    const entries = Object.entries(params).flatMap(
      ([wireName, value]): Array<[string, JsonValue]> => {
        const walk: IReadOnlyStripWalk = { models, path: [wireName] };
        const parameter = method.parameters.find((candidate) => candidate.wireName === wireName);
        if (parameter !== undefined) {
          return isParamsField(parameter) && !isSpreadBody(method, parameter)
            ? [[wireName, this.stripValue(value, parameter.type, walk, dropped)]]
            : [[wireName, value]];
        }
        const composed = composedFields.find(({ property }) => property.wireName === wireName);
        const owner = composed?.model ?? null;
        return owner === null
          ? [[wireName, value]]
          : Object.entries(
              this.stripModelFields({ [wireName]: value }, owner, { models, path: [] }, dropped),
            );
      },
    );
    const kept: IJsonObject = Object.fromEntries(entries);
    return { params: kept, dropped };
  }

  /**
   * Strips one value against its type.
   *
   * @param value - the example's value.
   * @param type - the type the request gives it.
   * @param walk - the models and the path of the value from the params field.
   * @param dropped - collects each field taken out.
   */
  private stripValue(
    value: JsonValue,
    type: TypeReference,
    walk: IReadOnlyStripWalk,
    dropped: IReadOnlyExampleField[],
  ): JsonValue {
    if (type.kind === TypeReferenceKind.array && isJsonArray(value)) {
      return value.map((item) => this.stripValue(item, type.items, walk, dropped));
    }
    const model =
      type.kind === TypeReferenceKind.model
        ? walk.models.find(({ name }) => name === type.name)
        : undefined;
    if (type.kind === TypeReferenceKind.object && isJsonObject(value)) {
      return this.stripObjectFields(value, { ...type, readOnlyOwner: null }, walk, dropped);
    }
    return model !== undefined && isJsonObject(value)
      ? this.stripModelFields(value, model, walk, dropped)
      : value;
  }

  /**
   * Whether an object takes no field but those it declares: it declares some, and neither takes extra ones,
   * composes a model nor holds a part that declares others.
   */
  private isFullyDeclared(source: IObjectFieldSource): boolean {
    return (
      source.properties.length > 0 &&
      source.additionalProperties === null &&
      source.composedModels.length === 0 &&
      source.unmergedTypes.length === 0
    );
  }

  /**
   * Strips the fields of an object typed as a model: a read-only field of a model used on both sides
   * is taken out, and every other field is stripped against its own type.
   *
   * @param value - the example's object.
   * @param model - the model that types it.
   * @param walk - the models and the path of the object from the params field.
   * @param dropped - collects each field taken out.
   */
  private stripModelFields(
    value: IJsonObject,
    model: IModelDefinition,
    walk: IReadOnlyStripWalk,
    dropped: IReadOnlyExampleField[],
  ): IJsonObject {
    // Where a request names the params model, the object holds its fields.
    const paramsModel = walk.models.find(({ name }) => name === model.paramsModelName);
    const source: IObjectFieldSource = {
      ...model,
      properties: [...model.properties, ...(paramsModel?.properties ?? [])],
      readOnlyOwner: model.wireUse === ModelWireUse.both ? model.name : null,
    };
    return this.stripObjectFields(value, source, walk, dropped);
  }

  /**
   * Strips the fields of an object.
   *
   * @param value - the example's object.
   * @param source - what declares its fields.
   * @param walk - the models and the path of the object from the params field.
   * @param dropped - collects each field taken out.
   */
  private stripObjectFields(
    value: IJsonObject,
    source: IObjectFieldSource,
    walk: IReadOnlyStripWalk,
    dropped: IReadOnlyExampleField[],
  ): IJsonObject {
    const { readOnlyOwner } = source;
    const isFullyDeclared = this.isFullyDeclared(source);
    const entries: Array<[string, JsonValue]> = [];
    for (const [wireName, field] of Object.entries(value)) {
      const property = source.properties.find((candidate) => candidate.wireName === wireName);
      const path = [...walk.path, wireName];
      if (property === undefined && isFullyDeclared) {
        dropped.push({ path, modelName: null });
      } else if (property?.isReadOnly === true && readOnlyOwner !== null) {
        dropped.push({ path, modelName: readOnlyOwner });
      } else {
        entries.push([
          wireName,
          property === undefined
            ? field
            : this.stripValue(field, property.type, { ...walk, path }, dropped),
        ]);
      }
    }
    return Object.fromEntries(entries);
  }
}
