import type { SchemaObject } from 'ajv';

/**
 * One node of the config JSON schema, typed for the members `StainlexConfigSchemaService` walks and fills.
 *
 * @remarks
 * Extends `SchemaObject`, so any node of the Stainless schema is one, and the walked members are typed
 * rather than `any`.
 */
export interface IStainlexConfigSchemaNode extends SchemaObject {
  /** The shape of each item of an array. */
  items?: IStainlexConfigSchemaNode;
  /** The shape of every other property of an object: `true` for any value, or one node for a map. */
  additionalProperties?: boolean | IStainlexConfigSchemaNode;
  /** The shapes of the named properties of an object. */
  properties?: Record<string, IStainlexConfigSchemaNode>;
  /** A reference to a shared definition, for example `#/$defs/resource`. */
  $ref?: string;
  /** The shared definitions the schema references. */
  $defs?: Record<string, IStainlexConfigSchemaNode>;
}
