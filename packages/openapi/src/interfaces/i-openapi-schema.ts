import type { JsonValue } from '@stainlex/config';

import type { IOpenApiDiscriminator } from './i-openapi-discriminator.js';

/**
 * One member of an `enum`: any JSON value, because OpenAPI allows object and array members.
 */
export type OpenApiEnumMember =
  string | number | boolean | null | OpenApiEnumMember[] | IOpenApiEnumObject;

/**
 * An object-valued `enum` member. An interface, because a type alias cannot refer to itself
 * through `Record`.
 */
export interface IOpenApiEnumObject {
  [key: string]: string | number | boolean | null | OpenApiEnumMember[] | IOpenApiEnumObject;
}

/**
 * A schema in a nested position: an `IOpenApiSchema`, or the boolean schema `true` ("anything") or
 * `false` ("nothing") that OpenAPI 3.1 allows.
 */
export type OpenApiSchemaNode = IOpenApiSchema | boolean;

/**
 * An OpenAPI schema object, as far as stainlex reads it.
 *
 * @remarks
 * A typed subset: keys stainlex does not read are still present at runtime (the document is a
 * spread copy of the parsed spec) but are not typed. Children are `IOpenApiSchema` themselves, so
 * a cycle is a graph edge, never an expansion: a `$ref` stays a string until the caller resolves it.
 *
 * The OpenAPI keys are checked by the document schema, so a value of the wrong type is
 * `OAS/NotValid`. The extension values are typed as plain JSON instead: the extension scan reports
 * one of the wrong JSON kind (`OAS/ExtensionShapeInvalid`, or the owner's own code), and each read
 * site narrows the value and ignores it otherwise (ruling F-c).
 */
export interface IOpenApiSchema {
  /** A reference such as `#/components/schemas/Account`. Never followed on read. */
  $ref?: string;
  /**
   * The JSON type. A 3.1 `[T, "null"]` is already normalised to `T` plus `nullable: true`, so an
   * array here is a genuine multi-type union (for example `[integer, number]`).
   */
  type?: string | string[];
  format?: string;
  /**
   * The OpenAPI 3.1 media type of a string's content, such as `image/png`: in a multipart request
   * body, stainlex reads such a string as a file (F15).
   */
  contentMediaType?: string;
  /** `true` for a 3.0 `nullable: true` and for a normalised 3.1 `[T, "null"]` (F19). */
  nullable?: boolean;
  description?: string;
  enum?: OpenApiEnumMember[];
  required?: string[];
  properties?: Record<string, OpenApiSchemaNode>;
  items?: OpenApiSchemaNode;
  /** `true` or `false` is the boolean form; a schema types the extra properties. */
  additionalProperties?: OpenApiSchemaNode;
  /** Not supported: any value raises `Unsupported/PropertyNames`. */
  propertyNames?: OpenApiSchemaNode;
  allOf?: OpenApiSchemaNode[];
  anyOf?: OpenApiSchemaNode[];
  oneOf?: OpenApiSchemaNode[];
  /** How a `oneOf` or `anyOf` picks its variant at runtime. */
  discriminator?: IOpenApiDiscriminator;
  /** The schema's title, which can name a union variant (F7). */
  title?: string;
  /** A 3.1 `const`: the one value the schema allows. */
  const?: OpenApiEnumMember;
  minimum?: number;
  maximum?: number;
  /** A 3.0 boolean, which makes `minimum` exclusive, or a 3.1 number, the exclusive bound itself. */
  exclusiveMinimum?: boolean | number;
  /** A 3.0 boolean, which makes `maximum` exclusive, or a 3.1 number, the exclusive bound itself. */
  exclusiveMaximum?: boolean | number;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  /** The fewest properties an object may have (T4). */
  minProperties?: number;
  /** The most properties an object may have (T4). */
  maxProperties?: number;
  /**
   * A schema the value must not match. Only `{required: [...]}` is modelled, as a set of
   * properties that must not all be present, and a `not` whose body is an `anyOf` of such sets, as
   * one set per entry (`listForbiddenPropertySets`, 2026-11-06); any other form raises
   * `Unsupported/NotKeyword` (T6).
   */
  not?: OpenApiSchemaNode;
  /** `true` marks a property the server sets: it is left out of request params types (F19). */
  readOnly?: boolean;
  /** `true` marks a property the server never returns: it is left out of response types (F19). */
  writeOnly?: boolean;
  /** Names the schema when it is a union variant (F8). Plain JSON: a string where read. */
  'x-stainless-variantName'?: JsonValue;
  /**
   * Gives enum members names: each key is a member's name, its value the member (F8). Plain JSON:
   * read only when it is an object.
   */
  'x-stainless-renameMap'?: JsonValue;
  /** Parallel to `enum`: `false`, or `true` or a message to deprecate that member (F8). Plain JSON. */
  'x-stainless-enum-deprecations'?: JsonValue;
  /** `true` promises a one-member enum never grows (F8). */
  'x-stainless-const'?: JsonValue;
  /** `true` confirms an untyped schema means any JSON value (F8). */
  'x-stainless-any'?: JsonValue;
  /** Marks the schema deprecated; on a declared model, so is the model (F7). */
  deprecated?: boolean;
  /**
   * Declares the schema a model: `<resource>.<model>`, or an object with that `path` and any model
   * config key (F8). Typed as plain JSON because it is untrusted: its shape is checked where it is
   * read, into an `IOpenApiModelExtension`.
   */
  'x-stainless-model'?: JsonValue;
  /** Leaves the schema out of every SDK (`true`), or out of the listed languages (F8). */
  'x-stainless-skip'?: JsonValue;
  /** Keeps the schema from becoming a named model, in every language or the listed ones (F8). */
  'x-stainless-model-skip'?: JsonValue;
  /** Makes the schema a named model only in the listed languages (F8). */
  'x-stainless-model-only'?: JsonValue;
  /** The deprecation message of a deprecated schema (F8). */
  'x-stainless-deprecation-message'?: JsonValue;
  /** On a request body's schema: a name for its params type, or `false` for none (F8). */
  'x-stainless-param'?: JsonValue;
  /** Parallel to `enum`: each member's description (S11). */
  'x-enum-descriptions'?: JsonValue;
  /**
   * The value used when the caller gives none. Plain JSON: the spec stage does not check it against
   * the schema.
   */
  default?: JsonValue;
  /** An example value of the schema (OpenAPI 3.0 and 3.1). Plain JSON, not checked against the schema. */
  example?: JsonValue;
  /** The OpenAPI 3.1 list of example values; a test value takes the first (M2c task 123). */
  examples?: JsonValue;
  /**
   * The schema generation uses in place of this one (F8). Applied when the document is normalised,
   * so the SDK model reads the replacement and the mock spec, written from the bundled document,
   * keeps the original. The spec stage does not validate extension values, so it is plain JSON:
   * it applies only when it is a valid schema object (`ReferenceResolverService.toSchema`).
   */
  'x-stainless-override-schema'?: JsonValue;
  /** `true` marks an object without properties as deliberately empty, not unknown (F8, F19). */
  'x-stainless-empty-object'?: JsonValue;
  /** `true` makes an enum a distinct type rather than an alias; Go only (F8, F23). */
  'x-stainless-nominal'?: JsonValue;
  /**
   * Gives the property its role in a pagination scheme: `{purpose, from_header?, is_top_level_array?,
   * required?}` (F8, F13). Plain JSON, because its shape is checked where it is read.
   */
  'x-stainless-pagination-property'?: JsonValue;
  /** Per-language name overrides: language, then name category, then name (F8, F7). Plain JSON. */
  'x-stainless-naming'?: JsonValue;
  /** `true` gives a type used as an array element the legacy `Item` suffix (F8, F21). */
  'x-stainless-typescript-use-array-suffix'?: JsonValue;
  /** `true` keeps a params model's earlier Go name once it appears in responses (F8, F23). */
  'x-stainless-go-rename-response-model'?: JsonValue;
  /** The Terraform attribute's configurability (F8, F29). Plain JSON: its value is checked on read. */
  'x-stainless-terraform-configurability'?: JsonValue;
  /** The Terraform collection kind of an array property, `list` or `set` (F8, F29). Plain JSON. */
  'x-stainless-collection-type'?: JsonValue;
  /** Whether a computed attribute is always sent on update (F8, F29). Plain JSON. */
  'x-stainless-terraform-always-send'?: JsonValue;
  /** The alternate names the CLI accepts for a property in piped input (F8, F30). Plain JSON. */
  'x-stainless-cli-data-alias'?: JsonValue;
}
