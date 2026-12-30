import type { IOpenApiDiscriminator, IOpenApiSchema, OpenApiSchemaNode } from '@stainlex/openapi';

import {
  hasOwnFields,
  isLoneAllOf,
  isFileSchema,
  isObjectSchema,
  isPureUnion,
  isShareableSchema,
  openApi31Prefix,
} from '../constants/schema-shape.constant.js';
import { PrimitiveKind } from '../enums/primitive-kind.enum.js';
import { TypeReferenceKind } from '../enums/type-reference-kind.enum.js';
import type { IArrayTypeReference } from '../interfaces/i-array-type-reference.js';
import type { ILocatedSchemaNode } from '../interfaces/i-located-schema-node.js';
import type { IModelTypeReference } from '../interfaces/i-model-type-reference.js';
import type { IObjectTypeReference } from '../interfaces/i-object-type-reference.js';
import type { ISchemaContext } from '../interfaces/i-schema-context.js';
import type { ISchemaTypeBuilder } from '../interfaces/i-schema-type-builder.js';
import type { ISchemaWalk } from '../interfaces/i-schema-walk.js';
import type { ISpecContext } from '../interfaces/i-spec-context.js';
import type { TypeReference } from '../interfaces/i-type-reference.js';
import type { ITypeReferenceParts } from '../interfaces/i-type-reference-parts.js';
import type { IUnionTypeReference } from '../interfaces/i-union-type-reference.js';

/**
 * Turns spec schemas into SDK-model type references (F7): the one place a schema walk recurses.
 *
 * @remarks
 * - Every `$ref` reached goes through `ReferenceResolverService`, so a dangling one is reported as
 *   `OAS/ReferenceNotFound` rather than silently becoming a hole in the SDK (F1). A reference to a
 *   declared model becomes a model reference without being opened, so models are shared. A chain of
 *   references is followed hop by hop. A schema a model's `deduplicate` lists is that model where it
 *   is written inline too. An undeclared reference is expanded inline; one met again
 *   while it is still being expanded is a recursive schema that is not a model,
 *   `Schema/RecursiveMustBeModel`, and a schema that is its own `$ref` is
 *   `Schema/DirectlyReferencesSelf`. Both are ignored: their type is `unknown`, the first marked
 *   `isRecursionCut` (ruling D1-a), where a test value has no valid derivation.
 * - `x-stainless-any` makes a schema `unknown` and silences `Schema/ObjectHasNoProperties`, which a
 *   bare `{}` and an object schema with no properties raise.
 * - A `const` or an `enum` is typed by `EnumModelService`; `oneOf` and `anyOf` by
 *   `UnionModelService`; an object and its `allOf` by `ObjectModelService`. Those take this service
 *   as their `ISchemaTypeBuilder` per call, so none of them depends on it.
 * - A single `allOf` entry with no properties beside it is that entry's type, made nullable by the
 *   outer schema (UNCONFIRMED, D38: the common "`$ref` with a description" wrapper). The scalar
 *   keywords and the `required` beside it apply to that type (T2, `ObjectModelService.buildLoneAllOf`). A `required` beside a `oneOf` or
 *   `anyOf` applies to every object variant, or to the one entry it collapses to (T2).
 * - Under normalizer V2 a `$ref`'d object schema that is not a model is one shared type, named by
 *   `NormalizerService` at each use; under V1 it is expanded at each use, with
 *   `Schema/NormalizerV1Difference` (D34, D42). The root of a method's or model's type and an
 *   `allOf` entry are never shared: one keeps its inferred name, the other is merged.
 * - Scalars are typed by `PrimitiveModelService`, with `format` and their value constraints;
 *   arrays carry `minItems` and `maxItems`. In a multipart request body a binary string is a file
 *   (F15).
 */
export class TypeReferenceService implements ISchemaTypeBuilder {
  /**
   * @param parts - the reference resolver, the pointer service, the schema diagnostics and the enum,
   *   union and object services.
   */
  constructor(private readonly parts: ITypeReferenceParts) {}

  /**
   * Builds the type reference of one schema.
   *
   * @param node - the schema, a 3.1 boolean schema, or `undefined` when the spec gives none.
   * @param context - the spec, the collector, the declared models and the variant-naming order.
   * @param location - the JSON pointer segments of where the schema sits, which locate its findings.
   * @returns the type reference. A missing, boolean or unresolvable schema is `unknown`.
   */
  buildTypeReference(
    node: OpenApiSchemaNode | undefined,
    context: ISchemaContext,
    location: readonly string[],
  ): TypeReference {
    const walk = this.parts.schemaReferenceWalkService.startWalk(location);
    if (node !== undefined && typeof node !== 'boolean' && node.$ref !== undefined) {
      const type = this.buildFromReference(node, context, walk, false);
      return this.parts.schemaExtensionService.applySchemaExtensions(
        type,
        node,
        walk.jsonPointer,
        context,
      );
    }
    return this.buildType(node, context, walk);
  }

  /**
   * Builds an object schema as an object, with its `allOf` merged in.
   *
   * @param schema - the object schema, already resolved if it was a `$ref`.
   * @param context - the spec, the collector, the declared models and the variant-naming order.
   * @param location - the JSON pointer segments of where the schema sits.
   * @param written - the schema as the spec writes it there, which may be a `$ref` to `schema`.
   * @returns its properties in spec order, its extra-properties type and its composed models.
   * @remarks
   * Only a request body's fields are read this way, so its type carries nothing. When the body is
   * a declared model's schema (a `$ref` to it, possibly through bare `$ref`s), the model carries the
   * schema's own `x-stainless-naming`; any other body's is reported as not honoured rather than
   * dropped (P1), at the component a `$ref` names.
   */
  buildObject(
    schema: IOpenApiSchema,
    context: ISchemaContext,
    location: readonly string[],
    written: IOpenApiSchema,
  ): IObjectTypeReference {
    const walk = this.parts.schemaReferenceWalkService.startWalk(location);
    const pointer = this.findUncarriedPointer(written, walk.jsonPointer, context);
    if (pointer !== null) {
      this.parts.namingOverrideExtensionService.reportUncarriedNamingOverrides(
        schema,
        pointer,
        context,
      );
    }
    return this.parts.objectModelService.buildObject(schema, context, walk, this);
  }

  /**
   * Builds one exclusive union of schemas that sit apart in the spec, each typed where it sits.
   *
   * @param entries - the schemas, in variant order, with their locations.
   * @param discriminator - the discriminator the union is read with, or `undefined` for none.
   * @param context - the spec, the collector, the declared models and the variant-naming order.
   * @returns the union, kept a union even with one variant (`UnionModelService.buildLocatedUnion`).
   */
  buildLocatedUnion(
    entries: readonly ILocatedSchemaNode[],
    discriminator: IOpenApiDiscriminator | undefined,
    context: ISchemaContext,
  ): IUnionTypeReference {
    return this.parts.unionModelService.buildLocatedUnion(entries, discriminator, context, this);
  }

  /**
   * Finds where a body schema's uncarried `x-stainless-naming` is written, following its chain of
   * bare `$ref`s without reporting, as `findSchema` reads.
   *
   * @param schema - the body schema as written.
   * @param jsonPointer - where it is written.
   * @param context - the spec and the declared models.
   * @returns `null` when the chain reaches a declared model, which carries the overrides; else the
   *   pointer of the component at the chain's end, which holds them, or `jsonPointer` when the
   *   schema is no `$ref`, so the finding points at a node that exists.
   */
  private findUncarriedPointer(
    schema: IOpenApiSchema,
    jsonPointer: string,
    context: ISchemaContext,
  ): string | null {
    const followedReferences: string[] = [];
    let pointer = jsonPointer;
    let current: IOpenApiSchema | null = schema;
    while (current?.$ref !== undefined && !followedReferences.includes(current.$ref)) {
      if (context.modelNamesByReference.has(current.$ref)) {
        return null;
      }
      followedReferences.push(current.$ref);
      pointer = this.parts.schemaDiagnosticService.toSchemaPointer(current.$ref);
      current = this.parts.referenceResolverService.lookUp(context.spec, current.$ref);
    }
    return pointer;
  }

  /**
   * Follows a schema's `$ref` chain to the schema at its end, reporting a dangling hop or a loop.
   *
   * @param schema - a schema that may be a bare reference.
   * @param context - the spec and the collector.
   * @returns the first schema in the chain that is not a reference, or `null`.
   * @see SchemaReferenceWalkService.resolveSchema
   */
  resolveSchema(schema: IOpenApiSchema, context: ISpecContext): IOpenApiSchema | null {
    return this.parts.schemaReferenceWalkService.resolveSchema(schema, context);
  }

  /**
   * Follows a schema's `$ref` chain without reporting anything.
   *
   * @param schema - a schema that may be a bare reference.
   * @param context - the spec.
   * @returns the first schema in the chain that is not a reference, or `null`.
   * @see SchemaReferenceWalkService.findSchema
   */
  findSchema(schema: IOpenApiSchema, context: ISpecContext): IOpenApiSchema | null {
    return this.parts.schemaReferenceWalkService.findSchema(schema, context);
  }

  /** {@inheritDoc ISchemaTypeBuilder.buildType} */
  buildType(
    node: OpenApiSchemaNode | undefined,
    context: ISchemaContext,
    walk: ISchemaWalk,
  ): TypeReference {
    if (node === undefined || typeof node === 'boolean') {
      return this.parts.primitiveModelService.toUnknown(false);
    }
    const type =
      node.$ref === undefined
        ? (this.findDeduplicatedModel(node, context, walk) ??
          this.buildFromSchema(node, context, walk))
        : this.buildFromReference(node, context, walk, true);
    return this.parts.schemaExtensionService.applySchemaExtensions(
      type,
      node,
      walk.jsonPointer,
      context,
    );
  }

  /** {@inheritDoc ISchemaTypeBuilder.followUndeclared} */
  followUndeclared(
    reference: string,
    context: ISchemaContext,
    walk: ISchemaWalk,
  ): IOpenApiSchema | null {
    return this.parts.schemaReferenceWalkService.followUndeclared(reference, context, walk);
  }

  /** {@inheritDoc ISchemaTypeBuilder.enterReference} */
  enterReference(reference: string, walk: ISchemaWalk): ISchemaWalk {
    return this.parts.schemaReferenceWalkService.enterReference(reference, walk);
  }

  /** {@inheritDoc ISchemaTypeBuilder.enterChild} */
  enterChild(walk: ISchemaWalk, ...keys: readonly string[]): ISchemaWalk {
    return this.parts.schemaReferenceWalkService.enterChild(walk, ...keys);
  }

  /**
   * Types a `$ref`: a declared model, or a type normalizer V2 shares, by name; anything else
   * expanded inline at this use.
   *
   * @param node - the schema holding the `$ref`, with any `nullable` beside it.
   * @param canShare - whether this use may name a shared type: not at the root of a method's or
   *   model's type, which keeps its own inferred name, and not as an `allOf` entry, which is merged.
   *   Inside a multipart body a `$ref` that holds a file at any depth is not shared either: there a
   *   binary string is a file (F15), so the same schema is another type than at a JSON use
   *   (stainlex's ruling, UNCONFIRMED). A `$ref` holding no file is shared there as anywhere else.
   */
  private buildFromReference(
    node: IOpenApiSchema,
    context: ISchemaContext,
    walk: ISchemaWalk,
    canShare: boolean,
  ): TypeReference {
    const reference = node.$ref ?? '';
    const isNullable = node.nullable === true;
    const isEmptyObject = node['x-stainless-empty-object'] === true;
    const isShared =
      canShare &&
      !(
        context.isMultipartBody &&
        this.parts.uploadSchemaWalkService.holdsFile(node, walk.jsonPointer, context)
      );
    const modelName = this.findNamedType(reference, context, isShared);
    if (modelName !== null) {
      return { kind: TypeReferenceKind.model, name: modelName, isNullable, isEmptyObject };
    }
    const target = this.followUndeclared(reference, context, walk);
    const sharedName =
      isShared && target !== null ? this.shareReference(reference, target, context, walk) : null;
    if (sharedName !== null) {
      return { kind: TypeReferenceKind.model, name: sharedName, isNullable, isEmptyObject };
    }
    return this.expandUndeclared(node, target, context, walk);
  }

  /** {@inheritDoc ISchemaTypeBuilder.expandUndeclared} */
  expandUndeclared(
    node: IOpenApiSchema,
    target: IOpenApiSchema | null,
    context: ISchemaContext,
    walk: ISchemaWalk,
  ): TypeReference {
    const reference = node.$ref ?? '';
    const isNullable = node.nullable === true;
    if (target === null) {
      return walk.expandingReferences.includes(reference)
        ? this.parts.primitiveModelService.toRecursionCut(isNullable)
        : this.parts.primitiveModelService.toUnknown(isNullable);
    }
    const resolved = this.buildType(target, context, this.enterReference(reference, walk));
    return isNullable ? { ...resolved, isNullable } : resolved;
  }

  private buildFromSchema(
    schema: IOpenApiSchema,
    context: ISchemaContext,
    walk: ISchemaWalk,
  ): TypeReference {
    if (schema['x-stainless-any'] === true) {
      return this.parts.primitiveModelService.toUnknown(schema.nullable === true);
    }
    const valueListType = this.parts.enumModelService.buildValueListType(
      schema,
      walk.jsonPointer,
      context,
    );
    if (valueListType !== null) {
      return valueListType;
    }
    if (isPureUnion(schema)) {
      const union = this.parts.unionModelService.buildUnion(schema, context, walk, this);
      return this.parts.normalizerService.mergeReferencedUnion(
        this.parts.objectConstraintService.requireProperties(union, schema, context),
        schema,
        context,
        walk.jsonPointer,
      );
    }
    if (isLoneAllOf(schema)) {
      return this.parts.objectModelService.buildLoneAllOf(schema, context, walk, this);
    }
    return this.buildStructuredType(schema, context, walk);
  }

  /**
   * Types an inline schema that a declared model's `deduplicate` lists by its pointer as that model.
   *
   * @returns the model reference, or `null` for a schema no model lists, and for the root of the
   *   model being defined, which is the model itself.
   */
  private findDeduplicatedModel(
    schema: IOpenApiSchema,
    context: ISchemaContext,
    walk: ISchemaWalk,
  ): IModelTypeReference | null {
    const modelName =
      walk.jsonPointer === context.ownModelPointer
        ? undefined
        : context.modelNamesByDuplicatePointer.get(walk.jsonPointer);
    return modelName === undefined
      ? null
      : {
          kind: TypeReferenceKind.model,
          name: modelName,
          isNullable: schema.nullable === true,
          isEmptyObject: schema['x-stainless-empty-object'] === true,
        };
  }

  /**
   * Names the type a `$ref` already has: a declared model, or, where this use may share, a type
   * normalizer V2 has already shared. A root never takes a shared name, so its inferred name does
   * not depend on whether an earlier use shared the schema (walk order, ruling M37).
   */
  private findNamedType(
    reference: string,
    context: ISchemaContext,
    canShare: boolean,
  ): string | null {
    const declaredName = context.modelNamesByReference.get(reference);
    if (declaredName !== undefined) {
      return declaredName;
    }
    return canShare ? this.parts.normalizerService.findSharedName(reference, context) : null;
  }

  /**
   * Hands a use of a referenced schema to the normalizer when it is one V2 shares
   * (`isShareableSchema`).
   *
   * @returns the shared type's name under V2; `null` under V1 (which warns) or for another schema.
   */
  private shareReference(
    reference: string,
    target: IOpenApiSchema,
    context: ISchemaContext,
    walk: ISchemaWalk,
  ): string | null {
    return isShareableSchema(target)
      ? this.parts.normalizerService.shareReference(reference, target, context, walk.jsonPointer)
      : null;
  }

  /**
   * Types a schema that is neither a value list, a union nor a lone `allOf`: an array, an object or
   * a scalar. In a multipart body a binary string is a file (`isFileSchema`, F15), keeping its
   * `format` and constraints.
   */
  private buildStructuredType(
    schema: IOpenApiSchema,
    context: ISchemaContext,
    walk: ISchemaWalk,
  ): TypeReference {
    if (schema.type === 'array') {
      return this.buildArray(schema, context, walk);
    }
    if (isObjectSchema(schema)) {
      const isEmptyByDesign = schema['x-stainless-empty-object'] === true;
      if (schema.allOf === undefined && !hasOwnFields(schema) && !isEmptyByDesign) {
        this.parts.schemaDiagnosticService.reportNoProperties(
          context,
          walk.jsonPointer,
          'The object schema lists no properties',
        );
      }
      return this.parts.objectModelService.buildObject(schema, context, walk, this);
    }
    const primitive = this.parts.primitiveModelService.buildPrimitive(schema, context, walk);
    const isOpenApi31 = context.spec.document.openapi.startsWith(openApi31Prefix);
    return context.isMultipartBody && isFileSchema(schema, isOpenApi31)
      ? { ...primitive, primitive: PrimitiveKind.file }
      : primitive;
  }

  private buildArray(
    schema: IOpenApiSchema,
    context: ISchemaContext,
    walk: ISchemaWalk,
  ): IArrayTypeReference {
    return {
      kind: TypeReferenceKind.array,
      items: this.buildType(schema.items, context, this.enterChild(walk, 'items')),
      minItems: schema.minItems ?? null,
      maxItems: schema.maxItems ?? null,
      ...(schema.uniqueItems === true ? { hasUniqueItems: true } : {}),
      isNullable: schema.nullable === true,
      namingOverrides: [],
    };
  }
}
