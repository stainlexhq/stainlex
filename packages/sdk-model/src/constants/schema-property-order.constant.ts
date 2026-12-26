import type { IClientModel } from '../interfaces/i-client-model.js';
import type { IMethodModel } from '../interfaces/i-method-model.js';
import type { IModelDefinition } from '../interfaces/i-model-definition.js';
import type { IObjectTypeReference } from '../interfaces/i-object-type-reference.js';
import type { IOrderedSdkModelParts } from '../interfaces/i-ordered-sdk-model-parts.js';
import type { IParameterModel } from '../interfaces/i-parameter-model.js';
import type { IPropertyModel } from '../interfaces/i-property-model.js';
import type { IResourceModel } from '../interfaces/i-resource-model.js';
import type { ISchemaField } from '../interfaces/i-schema-field.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import { ParameterLocation } from '../enums/parameter-location.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';

/** The wire names that lead their group, in this order (UNCONFIRMED: which leads when both appear). */
const leadingWireNames: readonly string[] = ['id', 'token'];

/**
 * The locations of a params object's non-path fields, in the order their blocks are written: query
 * before body (H `resources/workspaces/sessions/messages.py:185-194@9be4f05`, task 1329's Python
 * rule), headers last (grid-js-sdk `417cbde7` `src/resources/transfer-in.ts:76-98`,
 * `quotes.ts:391-477`, `cards.ts`, `transfer-out.ts`, whose `Body param` block always precedes the
 * `Header param` one; Go keeps headers last too, `goParamsFieldRunOrder`). A cookie, never written,
 * goes after them. No pin shows a query and a body block in one TypeScript params type
 * (UNCONFIRMED there).
 */
const parameterLocationOrder: readonly ParameterLocation[] = [
  ParameterLocation.query,
  ParameterLocation.body,
  ParameterLocation.header,
  ParameterLocation.cookie,
];

/**
 * Ranks a field within its group: `id`, then `token`, then the rest.
 *
 * @param field - a field.
 * @returns its rank, lower first.
 */
const rankLead = ({ wireName }: ISchemaField): number => {
  const index = leadingWireNames.indexOf(wireName);
  return index < 0 ? leadingWireNames.length : index;
};

/**
 * Compares two fields of one group: the lead first, then by wire name in code-point order.
 *
 * @param left - a field.
 * @param right - another field.
 * @returns the comparison, negative when `left` comes first.
 */
const compareFields = (left: ISchemaField, right: ISchemaField): number => {
  const rankDifference = rankLead(left) - rankLead(right);
  if (rankDifference !== 0) {
    return rankDifference;
  }
  if (left.wireName === right.wireName) {
    return 0;
  }
  return left.wireName < right.wireName ? -1 : 1;
};

/**
 * Orders a schema's fields as Stainless does in every target (F7; M18 tasks 1329 and 1368): the
 * required ones, then the optional ones; in each group `id` and `token` lead, then the rest by wire
 * name in code-point order.
 *
 * @remarks
 * Seen in three targets against specs that list the fields otherwise:
 * - TypeScript: hypeman-ts `22f83f9d` writes `VolumeMount` as `mount_path, volume_id`, then
 *   `overlay, overlay_size, readonly` (`src/resources/instances/instances.ts:743-769`), where the spec
 *   lists `volume_id, mount_path, readonly, overlay, overlay_size` (hypeman `ebac6953`
 *   `openapi.yml:60-83`); `Instance` puts `id` first (`instances.ts:353-476`); the params
 *   `InstanceCreateParams` are `image, name`, then the optional fields alphabetically (`:796-849`)
 *   against the spec's `name, image` (`openapi.yml:534-546`), and the tests write them so
 *   (`tests/api-resources/instances/instances.test.ts:13-58`).
 * - Go: hypeman-go `0.21.0` writes `VolumeMount` and `VolumeMountParam` in the same order
 *   (`instance.go:1299-1310,1339-1350`) and `Instance` with `ID` first (`instance.go:635-717`);
 *   lithic-go `0.116.0` writes `Token` before `Created` among `Account`'s required fields
 *   (`account.go:129-149`).
 * - Python: honcho-python-core `9be4f056` (`types/deriver_status.py:10-40`, `types/workspace.py:11-18`);
 *   lithic-python `0.130.0` leads with `token` (`types/claim_created_webhook_event.py`,
 *   `types/account_holder_updated_webhook_event.py:191-195`).
 *
 * `settings.sort_schema_properties: false` keeps the order given: isaacus-python `12b6674c`
 * (`types/embedding_response.py:10-17`) and isaacus-typescript `3c85fd30`
 * (`src/resources/rerankings.ts:77-132`, the spec's `model, query, texts, top_n, is_iql, …`).
 *
 * @param fields - the fields, in spec order.
 * @param isSorted - whether to sort them; `false` under `settings.sort_schema_properties: false`.
 * @returns them, ordered.
 */
export const orderSchemaFields = <T extends ISchemaField>(
  fields: readonly T[],
  isSorted: boolean,
): T[] =>
  isSorted
    ? [
        ...fields.filter(({ isRequired }) => isRequired).sort(compareFields),
        ...fields.filter(({ isRequired }) => !isRequired).sort(compareFields),
      ]
    : [...fields];

/**
 * Sorts an object's properties, and those of every object a type holds, at every depth.
 *
 * @param properties - the properties, in spec order.
 * @returns them sorted, each type's own objects sorted too.
 */
const sortProperties = (properties: readonly IPropertyModel[]): IPropertyModel[] =>
  orderSchemaFields(
    properties.map((property) => ({ ...property, type: sortTypeProperties(property.type) })),
    true,
  );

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

/**
 * Sorts a method's parameters and the inline objects they and its response hold. The positional
 * and path parameters keep their place first, in the order given (`MethodParameterService`); the
 * others follow one location block at a time (`parameterLocationOrder`), each block in
 * `orderSchemaFields` order (maintainer re-rule R32, task 1368 fix round 1). Go's params struct
 * keeps its own runs (`orderParamsFields`).
 */
const sortMethod = (method: IMethodModel): IMethodModel => {
  const parameters = method.parameters.map((parameter) => ({
    ...parameter,
    type: sortTypeProperties(parameter.type),
  }));
  const isLeading = ({ isPositional, location }: IParameterModel): boolean =>
    isPositional || location === ParameterLocation.path;
  return {
    ...method,
    parameters: [
      ...parameters.filter(isLeading),
      ...parameterLocationOrder.flatMap((location) =>
        orderSchemaFields(
          parameters.filter(
            (parameter) => !isLeading(parameter) && parameter.location === location,
          ),
          true,
        ),
      ),
    ],
    responseType: method.responseType === null ? null : sortTypeProperties(method.responseType),
    responseEnvelopeType:
      method.responseEnvelopeType === null ? null : sortTypeProperties(method.responseEnvelopeType),
    errorResponses: method.errorResponses.map((response) => ({
      ...response,
      type: response.type === null ? null : sortTypeProperties(response.type),
    })),
  };
};

/** A resource with its methods and sub-resources sorted. */
const sortResource = (resource: IResourceModel): IResourceModel => ({
  ...resource,
  methods: resource.methods.map(sortMethod),
  subresources: resource.subresources.map(sortResource),
});

/** The client with its own methods sorted. */
const sortClient = (client: IClientModel): IClientModel => ({
  ...client,
  methods: client.methods.map(sortMethod),
});

/**
 * Orders the fields of every declared model, of the inline objects of models, parameters and
 * responses, and of every method's parameters, as Stainless does (`orderSchemaFields`), unless
 * `settings.sort_schema_properties` is `false`, which keeps spec order. One rule the SDK model
 * carries for every target (M18 task 1368; Python's own pass from task 1329 moved here).
 *
 * @param parts - the models, the client and the resources, in spec order.
 * @param isSorted - `false` under `settings.sort_schema_properties: false`.
 * @returns them ordered, or themselves when not sorted.
 */
export const applySchemaPropertyOrder = <T extends IOrderedSdkModelParts>(
  parts: T,
  isSorted: boolean,
): T =>
  isSorted
    ? {
        ...parts,
        models: parts.models.map(sortDefinition),
        client: sortClient(parts.client),
        resources: parts.resources.map(sortResource),
      }
    : parts;
