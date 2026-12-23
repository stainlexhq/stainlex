import {
  type IMethodModel,
  type IModelDefinition,
  type IObjectTypeReference,
  type IPropertyModel,
  type IResourceModel,
  type ISdkModel,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

/** The property Stainless sorts before the others of its group. */
const leadingPropertyName = 'id';

/**
 * Compares two properties as Stainless orders a schema's properties: `id` first, then by wire name
 * in code-point order. The required-first split is `PythonClassService`'s.
 *
 * @param left - a property.
 * @param right - another property.
 * @returns the comparison, negative when `left` comes first.
 */
const compareProperties = (left: IPropertyModel, right: IPropertyModel): number => {
  const isLeftLeading = left.wireName === leadingPropertyName;
  const isRightLeading = right.wireName === leadingPropertyName;
  if (isLeftLeading !== isRightLeading) {
    return isLeftLeading ? -1 : 1;
  }
  if (left.wireName === right.wireName) {
    return 0;
  }
  return left.wireName < right.wireName ? -1 : 1;
};

/**
 * Whether the SDK sorts its schemas' properties as Stainless does: unless
 * `settings.sort_schema_properties` is `false` (task 1329), which keeps spec order for a model's
 * properties (`applySchemaPropertyOrder`) and a params class's fields (`orderRequestFields`), as
 * isaacus-python keeps both (`I types/embedding_response.py:10-17`, `I resources/rerankings.py:50-56@12b6674`).
 *
 * @param model - the SDK model.
 * @returns `false` only when the key is `false`.
 */
export const sortsSchemaProperties = (model: ISdkModel): boolean =>
  model.pythonTarget?.sortsSchemaProperties !== false;

/**
 * Sorts an object's properties, and those of every object a type holds, at every depth.
 *
 * @param properties - the properties, in spec order.
 * @returns them sorted, each type's own objects sorted too.
 */
const sortProperties = (properties: readonly IPropertyModel[]): IPropertyModel[] =>
  properties
    .map((property) => ({ ...property, type: sortTypeProperties(property.type) }))
    .sort(compareProperties);

/**
 * Sorts the properties of every inline object a type is or holds: an object's own, a list's items',
 * a map's values' and a union's variants'. A declared model is sorted where it is declared.
 *
 * @param type - the type.
 * @returns the type, its objects' properties sorted.
 */
function sortTypeProperties(type: TypeReference): TypeReference {
  switch (type.kind) {
    case TypeReferenceKind.object:
      return sortObjectProperties(type);
    case TypeReferenceKind.array:
      return { ...type, items: sortTypeProperties(type.items) };
    case TypeReferenceKind.union:
      return {
        ...type,
        variants: type.variants.map((variant) => ({
          ...variant,
          type: sortTypeProperties(variant.type),
        })),
      };
    case TypeReferenceKind.model:
    case TypeReferenceKind.primitive:
    case TypeReferenceKind.enum:
    case TypeReferenceKind.constant:
      return type;
  }
}

/** An inline object with its properties sorted, and those of its map values. */
function sortObjectProperties(type: IObjectTypeReference): IObjectTypeReference {
  const { additionalProperties } = type;
  return {
    ...type,
    properties: sortProperties(type.properties),
    additionalProperties:
      additionalProperties === null ? null : sortTypeProperties(additionalProperties),
  };
}

/** A declared model with its properties sorted, and those of the type it aliases. */
const sortDefinition = (definition: IModelDefinition): IModelDefinition => ({
  ...definition,
  properties: sortProperties(definition.properties),
  nonObjectType:
    definition.nonObjectType === null ? null : sortTypeProperties(definition.nonObjectType),
});

/** A method with the inline objects of its response sorted. */
const sortMethod = (method: IMethodModel): IMethodModel => ({
  ...method,
  responseType: method.responseType === null ? null : sortTypeProperties(method.responseType),
});

/** A resource with its methods' and sub-resources' responses sorted. */
const sortResource = (resource: IResourceModel): IResourceModel => ({
  ...resource,
  methods: resource.methods.map(sortMethod),
  subresources: resource.subresources.map(sortResource),
});

/**
 * Orders every model's properties as Stainless does unless `settings.sort_schema_properties` is
 * `false` (task 1329): `id` first, then alphabetically, each class then putting its required fields
 * before its optional ones (`PythonClassService`). Run once on the SDK model before the Python
 * writer reads it, beside `PythonNamingOverrideService.applyNamingOverrides`.
 *
 * @remarks
 * Seen in H (honcho-python-core `9be4f056`): `types/deriver_status.py:10-40` writes
 * `completed_work_units, in_progress_work_units, pending_work_units, total_work_units`, then the
 * optional `session_id`/`sessions`, against the spec's other order
 * (`test/fixtures/openapi/honcho/openapi.json`); `types/workspace.py:11-18` writes `id` first;
 * `types/workspaces/sessions/message.py:11-26` likewise. isaacus-python (`12b6674c`), whose config sets
 * `sort_schema_properties: false` (`test/fixtures/config/real/isaacus-dev-openapi/stainless.yml:108`),
 * keeps spec order (`types/embedding_response.py:10-17`: `index`, then `embedding`).
 *
 * Only declared models and the inline objects of models and responses are sorted here: a params
 * type orders its fields itself (`orderRequestFields`), in spec order too when the key is `false`
 * (`sortsSchemaProperties`; I keeps its params so, `I resources/rerankings.py:50-56@12b6674`).
 *
 * @param model - the SDK model.
 * @returns the model, its properties sorted, or the model itself when the key is `false`.
 */
export const applySchemaPropertyOrder = (model: ISdkModel): ISdkModel =>
  sortsSchemaProperties(model)
    ? {
        ...model,
        models: model.models.map(sortDefinition),
        resources: model.resources.map(sortResource),
      }
    : model;
