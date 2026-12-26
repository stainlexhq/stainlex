import {
  type IArrayTypeReference,
  type IEnumTypeReference,
  type IModelDefinition,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPrimitiveTypeReference,
  type IPropertyModel,
  type IUnionTypeReference,
  type IValueConstraintsModel,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { mcpStringFormats } from '../constants/mcp-string-formats.constant.js';
import { mcpToolTextLimits } from '../constants/mcp-tool-text-limits.constant.js';
import type { IMcpJsonSchema } from '../interfaces/i-mcp-json-schema.js';
import type { IMcpObjectFields } from '../interfaces/i-mcp-object-fields.js';
import type { IMcpObjectParts } from '../interfaces/i-mcp-object-parts.js';
import { toToolText } from './to-tool-text.function.js';

/** A file in a tool's input: `endpoint-arguments.ts` makes the SDK's file of it. The server reads none from its disk. */
const fileSchema: IMcpJsonSchema = {
  type: 'object',
  properties: {
    data: { type: 'string', description: 'The bytes of the file, as base64 text.' },
    name: { type: 'string', description: 'The name of the file.' },
  },
  required: ['data'],
  additionalProperties: false,
};

/** What each scalar is in JSON Schema; an unknown value takes anything. */
const schemaByPrimitive: Readonly<Record<PrimitiveKind, IMcpJsonSchema>> = {
  [PrimitiveKind.string]: { type: 'string' },
  [PrimitiveKind.integer]: { type: 'integer' },
  [PrimitiveKind.number]: { type: 'number' },
  [PrimitiveKind.boolean]: { type: 'boolean' },
  [PrimitiveKind.unknown]: {},
  [PrimitiveKind.file]: fileSchema,
};

/**
 * Writes the types of a request as JSON Schema, for the endpoint tools of the generated MCP server (F31, M9 task 770).
 *
 * @remarks
 * - **Models** are references, `#/$defs/<name>`, never copies, so a recursive one ends and each is written once.
 * - **Fields** that only the server sets (`readOnly`) are left out, as they are in what the SDK sends. Fields of the
 *   models an object composes join its own.
 * - **Alternatives** are `anyOf`, also those of a `oneOf`: a value that fits two of them is for the API to judge.
 * - A `pattern` is not carried. It may be of another dialect than JavaScript's, or take for ever on a long text.
 */
export class McpInputSchemaService {
  /**
   * Writes a type.
   *
   * @param type - the type.
   * @param definitions - every declared model by name, for a model whose request has a model of its own.
   * @returns its schema.
   */
  toSchema(
    type: TypeReference,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpJsonSchema {
    const schema = this.toValueSchema(type, definitions);
    return type.isNullable ? this.allowNull(schema) : schema;
  }

  /**
   * Writes a declared model.
   *
   * @param definition - the model.
   * @param definitions - every declared model by name.
   * @returns its schema: a reference to the other model for an alias.
   */
  toModelSchema(
    definition: IModelDefinition,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpJsonSchema {
    if (definition.aliasOf !== null) {
      return { $ref: `#/$defs/${definition.aliasOf}` };
    }
    const schema =
      definition.nonObjectType === null
        ? this.toObjectSchema(definition, definitions)
        : this.toSchema(definition.nonObjectType, definitions);
    return this.describe(schema, definition.description);
  }

  /**
   * Adds what a field is to its schema.
   *
   * @param schema - the schema.
   * @param description - the spec's text, or `null`.
   * @returns the schema with the text, cleaned and cut.
   */
  describe(schema: IMcpJsonSchema, description: string | null): IMcpJsonSchema {
    const text = toToolText(description ?? '', mcpToolTextLimits.fieldDescription);
    return text === '' ? schema : { ...schema, description: text };
  }

  /**
   * Gathers the fields of an object and of the models it composes. A field of its own replaces a composed one.
   *
   * @param parts - the object.
   * @param definitions - every declared model by name.
   * @returns the fields a request may send, and what else a value must fit.
   */
  collectFields(
    parts: IMcpObjectParts,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpObjectFields {
    const fields = new Map<string, IPropertyModel>();
    const otherTypes: TypeReference[] = [];
    const visited = new Set<string>();
    const add = (source: IMcpObjectParts): void => {
      for (const model of source.composedModels) {
        const definition = this.findComposedObject(model, definitions);
        if (definition === null) {
          otherTypes.push(model);
        } else if (!visited.has(definition.name)) {
          visited.add(definition.name);
          add(definition);
        }
      }
      otherTypes.push(...source.unmergedTypes);
      for (const property of source.properties) {
        fields.set(property.wireName, property);
      }
    };
    add(parts);
    return { fields: [...fields.values()].filter(({ isReadOnly }) => !isReadOnly), otherTypes };
  }

  /**
   * Lists where a type holds a file.
   *
   * @param type - the type.
   * @returns the names that lead to each file, `*` for each item of a list or a map; a file itself is the empty path. A
   *   declared model never holds one (`UnmodelledShapeKind.fileInDeclaredModel`).
   */
  listFilePaths(type: TypeReference): string[][] {
    if (type.kind === TypeReferenceKind.array) {
      return this.listFilePaths(type.items).map((path) => ['*', ...path]);
    }
    if (type.kind === TypeReferenceKind.object) {
      return this.listObjectFilePaths(type);
    }
    if (type.kind === TypeReferenceKind.union) {
      return type.variants.flatMap((variant) => this.listFilePaths(variant.type));
    }
    const isFile =
      type.kind === TypeReferenceKind.primitive && type.primitive === PrimitiveKind.file;
    return isFile ? [[]] : [];
  }

  private listObjectFilePaths({
    properties,
    additionalProperties,
  }: IObjectTypeReference): string[][] {
    return [
      ...properties.flatMap(({ type, wireName }) =>
        this.listFilePaths(type).map((path) => [wireName, ...path]),
      ),
      ...(additionalProperties === null
        ? []
        : this.listFilePaths(additionalProperties).map((path) => ['*', ...path])),
    ];
  }

  /** Writes a type, without `null`. */
  private toValueSchema(
    type: TypeReference,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpJsonSchema {
    switch (type.kind) {
      case TypeReferenceKind.primitive:
        return this.toPrimitiveSchema(type);
      case TypeReferenceKind.model:
        return this.toReference(type, definitions);
      case TypeReferenceKind.array:
        return this.toArraySchema(type, definitions);
      case TypeReferenceKind.object:
        return this.toObjectSchema(type, definitions);
      case TypeReferenceKind.enum:
        return this.toEnumSchema(type);
      case TypeReferenceKind.union:
        return this.toUnionSchema(type, definitions);
      case TypeReferenceKind.constant:
        return { enum: [type.value] };
    }
  }

  /** Refers to a model, or to the one its requests have in its place (`param_model`). */
  private toReference(
    { name }: IModelTypeReference,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpJsonSchema {
    return { $ref: `#/$defs/${definitions.get(name)?.paramsModelName ?? name}` };
  }

  private toArraySchema(
    { items, minItems, maxItems }: IArrayTypeReference,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpJsonSchema {
    return {
      type: 'array',
      items: this.toSchema(items, definitions),
      ...(minItems === null ? {} : { minItems }),
      ...(maxItems === null ? {} : { maxItems }),
    };
  }

  private toPrimitiveSchema({
    primitive,
    format,
    constraints,
  }: IPrimitiveTypeReference): IMcpJsonSchema {
    return {
      ...schemaByPrimitive[primitive],
      ...(primitive === PrimitiveKind.string && format !== null && mcpStringFormats.has(format)
        ? { format }
        : {}),
      ...(constraints === null ? {} : this.toLimits(constraints)),
    };
  }

  private toLimits(constraints: IValueConstraintsModel): IMcpJsonSchema {
    const { minimum, maximum, isMinimumExclusive, isMaximumExclusive, minLength, maxLength } =
      constraints;
    return {
      ...(minimum === null
        ? {}
        : { [isMinimumExclusive ? 'exclusiveMinimum' : 'minimum']: minimum }),
      ...(maximum === null
        ? {}
        : { [isMaximumExclusive ? 'exclusiveMaximum' : 'maximum']: maximum }),
      ...(minLength === null ? {} : { minLength }),
      ...(maxLength === null ? {} : { maxLength }),
    };
  }

  private toEnumSchema({ primitive, members }: IEnumTypeReference): IMcpJsonSchema {
    return { ...schemaByPrimitive[primitive], enum: members.map(({ value }) => value) };
  }

  private toUnionSchema(
    { variants }: IUnionTypeReference,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpJsonSchema {
    return { anyOf: variants.map(({ type }) => this.toSchema(type, definitions)) };
  }

  /** Writes an object. One with parts that have no list of fields is open, as those parts name fields too. */
  private toObjectSchema(
    parts: IMcpObjectParts,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IMcpJsonSchema {
    const { fields, otherTypes } = this.collectFields(parts, definitions);
    const required = fields.filter(({ isRequired }) => isRequired).map(({ wireName }) => wireName);
    const { additionalProperties, isClosed } = parts;
    return {
      type: 'object',
      ...(fields.length === 0
        ? {}
        : {
            properties: Object.fromEntries(
              fields.map((field) => [
                field.wireName,
                this.describe(this.toSchema(field.type, definitions), field.description),
              ]),
            ),
          }),
      ...(required.length === 0 ? {} : { required }),
      ...(isClosed && otherTypes.length === 0 ? { additionalProperties: false } : {}),
      ...(additionalProperties === null
        ? {}
        : { additionalProperties: this.toSchema(additionalProperties, definitions) }),
      ...(otherTypes.length === 0
        ? {}
        : { allOf: otherTypes.map((type) => this.toSchema(type, definitions)) }),
    };
  }

  /** Finds the model behind a composed one when it is an object, through its aliases. */
  private findComposedObject(
    { name }: IModelTypeReference,
    definitions: ReadonlyMap<string, IModelDefinition>,
  ): IModelDefinition | null {
    const definition = definitions.get(name);
    const target = definitions.get(definition?.aliasOf ?? name);
    return target?.nonObjectType === null ? target : null;
  }

  /** Lets a schema take `null` too. */
  private allowNull(schema: IMcpJsonSchema): IMcpJsonSchema {
    const { type, enum: values, $ref, anyOf } = schema;
    if ($ref !== undefined || anyOf !== undefined) {
      return { anyOf: [...(anyOf ?? [schema]), { type: 'null' }] };
    }
    return {
      ...schema,
      ...(typeof type === 'string' ? { type: [type, 'null'] } : {}),
      ...(values === undefined ? {} : { enum: [...values, null] }),
    };
  }
}
