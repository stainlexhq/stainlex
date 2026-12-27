import { isJsonArray, isJsonObject, type JsonValue } from '@stainlex/config';

import { describeParameterStyle } from '../constants/parameter-style.constant.js';
import { toQuietSchemaContext } from '../constants/quiet-schema-context.constant.js';
import { sortTypeProperties } from '../constants/schema-property-order.constant.js';
import { isObjectSchema, isPureUnion } from '../constants/schema-shape.constant.js';
import { SchemaDirection } from '../enums/schema-direction.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IDocumentedSchema } from '../interfaces/i-documented-schema.js';
import type { IDocumentedSchemaParts } from '../interfaces/i-documented-schema-parts.js';
import type { IDocumentedSchemas } from '../interfaces/i-documented-schemas.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';

/** Where a spec keeps the schemas it names. */
const componentSchemasPointer = '/components/schemas/';

/**
 * Types the schemas only the documentation shows, when it asks for them (R76).
 *
 * @remarks
 * - **One per build.** Unlike the services beside it, it holds one build's context and what it has typed so far.
 * - **No data.** The SDK model it hangs on is plain data, compared and written as such. Its state is in `#` fields, which
 *   neither a comparison nor JSON sees.
 * - **Growth.** An object or a union that another schema refers to is named there and typed on its own, once, so a
 *   schema of many levels costs what the spec holds of it, however often its parts are used. A scalar or a list is
 *   written where it is used, as its name alone would say less.
 * - **Quiet.** No SDK writes these types, so building one raises no finding and claims no name.
 */
export class DocumentedSchemaService implements IDocumentedSchemas {
  /** The context the schemas are typed in, made when the first one is. */
  #quietContext: ISchemaContext | null = null;

  /** The references this has given a name, by that name. */
  readonly #referencesByName = new Map<string, string>();

  /** The schemas typed so far, by the reference to each. */
  readonly #schemas = new Map<string, IDocumentedSchema | null>();

  /** The services that type a schema. */
  readonly #parts: IDocumentedSchemaParts;

  /** The build's schema context. */
  readonly #context: ISchemaContext;

  /** The SDK model's models, whose names no other schema takes, and whether fields are sorted. */
  readonly #model: Pick<ISdkModel, 'models' | 'sortsSchemaProperties'>;

  /**
   * @param parts - the services that type a schema.
   * @param context - the build's schema context.
   * @param model - the SDK model's models and field order.
   */
  constructor(
    parts: IDocumentedSchemaParts,
    context: ISchemaContext,
    model: Pick<ISdkModel, 'models' | 'sortsSchemaProperties'>,
  ) {
    this.#parts = parts;
    this.#context = context;
    this.#model = model;
  }

  /** {@inheritDoc IDocumentedSchemas.buildType} */
  buildType(schemaPointer: string): TypeReference | null {
    const reference = `#${schemaPointer}`;
    const name = this.resolveContext().modelNamesByReference.get(reference);
    return name === undefined
      ? (this.typeOnce(reference)?.type ?? null)
      : { kind: TypeReferenceKind.model, name, isNullable: false, isEmptyObject: false };
  }

  /** {@inheritDoc IDocumentedSchemas.findSchema} */
  findSchema(name: string): IDocumentedSchema | null {
    const reference = this.#referencesByName.get(name);
    return reference === undefined ? null : this.typeOnce(reference);
  }

  /** {@inheritDoc IDocumentedSchemas.readParameterStyle} */
  readParameterStyle(parameterPointer: string): string | null {
    const { bundledDocument } = this.#context.spec;
    const parameter = this.#parts.specPointerService.readAt(bundledDocument, parameterPointer);
    return parameter !== undefined && isJsonObject(parameter)
      ? describeParameterStyle(parameter)
      : null;
  }

  /** Types the schema a reference points at, or gives what it has typed already. */
  private typeOnce(reference: string): IDocumentedSchema | null {
    const known = this.#schemas.get(reference);
    if (known !== undefined) {
      return known;
    }
    const schema = this.typeSchema(reference);
    this.#schemas.set(reference, schema);
    return schema;
  }

  /** Types the schema a reference points at, its fields in the SDK model's order. */
  private typeSchema(reference: string): IDocumentedSchema | null {
    const { referenceResolverService, specPointerService, typeReferenceService } = this.#parts;
    const context = this.resolveContext();
    const schema = referenceResolverService.lookUp(context.spec, reference);
    if (schema === null) {
      return null;
    }
    const location = specPointerService.parse(reference.slice(1)) ?? [];
    const type = typeReferenceService.buildTypeReference(schema, context, location);
    return {
      type: this.#model.sortsSchemaProperties ? sortTypeProperties(type) : type,
      description: schema.description ?? null,
    };
  }

  /** Makes the context, once: every schema with parts of its own has a name in it, as a declared model has. */
  private resolveContext(): ISchemaContext {
    this.#quietContext ??= {
      ...toQuietSchemaContext(this.#context),
      direction: SchemaDirection.response,
      modelNamesByReference: this.nameReferences(),
    };
    return this.#quietContext;
  }

  /** Names each object and union schema the spec refers to: a model by its type name, another by its own name. */
  private nameReferences(): ReadonlyMap<string, string> {
    const context = this.#context;
    const modelNames = new Set(this.#model.models.map(({ name }) => name));
    const names = new Map([
      ...(context.sharedTypes?.namesByReference ?? []),
      ...context.modelNamesByReference,
    ]);
    for (const reference of listReferences(context.spec.bundledDocument)) {
      const schema = names.has(reference)
        ? null
        : this.#parts.referenceResolverService.lookUp(context.spec, reference);
      if (schema !== null && (isObjectSchema(schema) || isPureUnion(schema))) {
        const name = this.nameSchema(reference, modelNames);
        names.set(reference, name);
        this.#referencesByName.set(name, reference);
      }
    }
    return names;
  }

  /** Names a schema by its key among the components; by its pointer when a model has that name, or it has no key. */
  private nameSchema(reference: string, modelNames: ReadonlySet<string>): string {
    const pointer = reference.slice(1);
    const segments = this.#parts.specPointerService.parse(pointer) ?? [];
    const [, , key] = segments;
    return pointer.startsWith(componentSchemasPointer) &&
      segments.length === 3 &&
      key !== undefined &&
      !modelNames.has(key)
      ? key
      : pointer;
  }
}

/** Lists every `$ref` a document holds, each once, in document order. */
function listReferences(document: JsonValue): Set<string> {
  const references = new Set<string>();
  const pending: JsonValue[] = [document];
  for (let node = pending.pop(); node !== undefined; node = pending.pop()) {
    if (isJsonArray(node)) {
      pending.push(...node.toReversed());
    } else if (isJsonObject(node)) {
      const { $ref: reference } = node;
      if (typeof reference === 'string' && reference.startsWith('#')) {
        references.add(reference);
      }
      pending.push(...Object.values(node).toReversed());
    }
  }
  return references;
}
