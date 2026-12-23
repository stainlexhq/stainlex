import type { ModelWireUse } from '../enums/model-wire-use.enum.js';
import type { IDeprecationModel } from './i-deprecation-model.js';
import type { IModelTypeReference } from './i-model-type-reference.js';
import type { INamingOverrideModel } from './i-naming-override-model.js';
import type { IObjectConstraintsModel } from './i-object-constraints-model.js';
import type { IPropertyModel } from './i-property-model.js';
import type { TypeReference } from './i-type-reference.js';

/**
 * A model declared under `resources.<r>.models`, or under a sub-resource's `models` (F7): one named
 * type that every method using its schema shares.
 */
export interface IModelDefinition {
  /** The type name, PascalCase: `account` in the config becomes `Account`. */
  name: string;
  /**
   * The type name the model had before the SDK model renamed it for sharing a resource class's name
   * (`ModelDeclarationService.renameClassClashes`), for example `SnapshotSchedule` for a `name` of
   * `SnapshotSchedule2`; `null` when it was not renamed. Read by a target whose resource classes
   * never take a model's name, so it writes the model under this name (Go, task 639 Go 4d).
   */
  nameBeforeClassRename: string | null;
  /**
   * The JSON pointer of its schema, which locates findings about it, for example
   * `/components/schemas/Account`; `null` for an alias model, which has no schema of its own and so
   * no spec location. The SDK model's own findings about an alias sit at its declaration.
   */
  specPointer: string | null;
  /**
   * The config key path it is declared at, for example `resources.accounts.models.account`, which a
   * fix patch edits (task 1313); `null` for a model the config does not declare: one an
   * `x-stainless-model` extension or a shared inline schema makes, or a target's own.
   */
  configKeyPath: string | null;
  /**
   * The snake_case names of the resource that declares it, from the top of `resources` down, for
   * example `['accounts', 'cards']` for `resources.accounts.subresources.cards.models`, or
   * `['$shared']`, so a target writer can place the model in that resource's file without reading
   * the config.
   */
  resourcePath: readonly string[];
  /**
   * Whether the resource that declares it sets `standalone_api: true`, copied from the resource as
   * {@link resourcePath} is, so a target writer can place the model without walking the resource tree.
   */
  isStandaloneApi: boolean;
  /** The schema's properties, in the order the spec lists them, with its `allOf` merged in. */
  properties: readonly IPropertyModel[];
  /**
   * The type of the properties `properties` does not list, from `additionalProperties`, or `null`
   * when it is absent or `false` (D41).
   */
  additionalProperties: TypeReference | null;
  /**
   * Whether `additionalProperties: false` closes the model: on its own schema, or on an `allOf` entry
   * merged into it, which closes the model to the names that entry declares and so, at least, to
   * the names `properties` lists (D3 I3). Read so a target can tell whether a value with a property
   * the object does not declare is refused; the written types do not change with it.
   */
  isClosed: boolean;
  /** The declared models the schema's `allOf` composes into it, in `allOf` order (F7). */
  composedModels: readonly IModelTypeReference[];
  /** The parts of the schema no object can merge, as `IObjectTypeReference.unmergedTypes` (F7). */
  unmergedTypes: readonly TypeReference[];
  /** What the schema says of its properties as a whole, as `IObjectTypeReference.objectConstraints`. */
  objectConstraints: IObjectConstraintsModel | null;
  /**
   * The model's type when its schema is not an object (a union, an enum, a constant, a scalar, an
   * array or another model), or `null` for an object model, whose type is its properties. An
   * `x-stainless-empty-object` schema is an object model of no properties (F19).
   */
  nonObjectType: TypeReference | null;
  /** The schema's `description`, or `null` when it has none. */
  description: string | null;
  /**
   * The type name of the model this one re-exports, for an alias model (`type: alias`), or `null`.
   * An alias has no fields of its own.
   */
  aliasOf: string | null;
  /**
   * Its deprecation, or `null` when it is not deprecated: from `deprecated` in the config, a message
   * or a per-language map, else the schema's `deprecated` and `x-stainless-deprecation-message`
   * (`defaultMessage` is `''` for a deprecation without a message).
   */
  deprecation: IDeprecationModel | null;
  /** The type name of the model's params counterpart, from `param_model`, or `null`. */
  paramsModelName: string | null;
  /**
   * The targets that do not generate this model as a named type, in the config reference's language
   * order, `node` read as `typescript`: from `skip` and `only`, and the schema's `x-stainless-skip`,
   * `x-stainless-model-skip` and `x-stainless-model-only`. Writers never re-read those keys.
   */
  excludedTargets: readonly string[];
  /** `force_generation: true`: the model is generated even when no endpoint uses it. */
  isForced: boolean;
  /**
   * `force_params_generation: true`: the model's params form is generated even when no endpoint
   * uses it. Read into the model only: no target writes a params form of a model yet (ruling M19,
   * research follow-up 36-R1).
   */
  isParamsForced: boolean;
  /**
   * `x-stainless-go-rename-response-model`: the model keeps its earlier Go name once it appears in
   * responses (F23; D31: carried only).
   */
  keepsGoParamsName: boolean;
  /** The schema's `x-stainless-naming` overrides, in the order the spec writes them. */
  namingOverrides: readonly INamingOverrideModel[];
  /**
   * Which sides of the wire use the model (TS-2, OD-6), read by the writer to decide whether it
   * also writes a params form. Recorded once every method is built, by walking each method's
   * request and response types and, through them, every model they reach
   * (`ModelWireUseService.recordWireUse`).
   *
   * @remarks
   * A model reached from no method is `response`, which writes it unchanged.
   */
  wireUse: ModelWireUse;
  /**
   * Whether a method reaches the model: a request or response type of some method names it, at any
   * depth, as `wireUse` walks them, or a bound operation names it in the spec (an error response
   * or an unwrapped envelope included), or, for an alias, its target is reached. Recorded with `wireUse`
   * (`ModelWireUseService.recordWireUse`). Read by a target that leaves out a declared model no
   * method reaches unless `force_generation` keeps it (Go, D113); the others write every model.
   */
  isReachedByMethod: boolean;
  /**
   * Whether a `force_generation` model reaches it: it is forced, or a forced model names it at any
   * depth, or, for an alias, its target is so reached. Recorded with `isReachedByMethod`; Go writes a
   * model either reaches (D113, fix round 2).
   */
  isReachedByForcedModel: boolean;
}
