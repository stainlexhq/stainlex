import type { IParameterModel } from '@stainlex/sdk-model';

/** A JSON Schema of an endpoint tool's input, with the keywords the generated MCP server uses (F31, M9 task 770). */
export interface IMcpJsonSchema {
  /** A model of the same file, `#/$defs/<name>`. */
  $ref?: string;
  /** The JSON types it takes. */
  type?: string | readonly string[];
  /** The values it takes, when they are listed. */
  enum?: ReadonlyArray<string | number | boolean | null>;
  /** The fields of an object. */
  properties?: Readonly<Record<string, IMcpJsonSchema>>;
  /** The fields an object must have. */
  required?: readonly string[];
  /** What the other fields of an object are, or `false` for none. */
  additionalProperties?: IMcpJsonSchema | false;
  /** The items of a list. */
  items?: IMcpJsonSchema;
  /** The fewest items. */
  minItems?: number;
  /** The most items. */
  maxItems?: number;
  /** Schemas of which one must fit. */
  anyOf?: readonly IMcpJsonSchema[];
  /** Schemas that must all fit. */
  allOf?: readonly IMcpJsonSchema[];
  /** A format of JSON Schema (`mcpStringFormats`). */
  format?: string;
  /** The shortest text. */
  minLength?: number;
  /** The longest text. */
  maxLength?: number;
  /** The lowest number. */
  minimum?: number;
  /** The number it must be above. */
  exclusiveMinimum?: number;
  /** The highest number. */
  maximum?: number;
  /** The number it must be below. */
  exclusiveMaximum?: number;
  /** What it is, for the model that fills it in. */
  description?: string;
  /** What the API takes when it is left out. */
  default?: NonNullable<IParameterModel['defaultValue']>;
}
