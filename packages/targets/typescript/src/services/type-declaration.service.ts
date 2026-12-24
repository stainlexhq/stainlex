import {
  type IModelDefinition,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPropertyModel,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IComposedTypeSource, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { arrayTypeName, mapTypeName } from '../constants/reserved-type-names.constant.js';
import { typescriptTarget } from '../constants/typescript-target.constant.js';

import { TypeScriptDeclarationKind } from '../enums/typescript-declaration-kind.enum.js';
import type { ITypeScriptDeclaration } from '../interfaces/i-typescript-declaration.js';
import type { INestedTypeHolder } from '../interfaces/i-nested-type-holder.js';
import type { ITypeDeclarationParts } from '../interfaces/i-type-declaration-parts.js';
import type { ITypeMemberWriter } from '../interfaces/i-type-member-writer.js';
import type { ITypeRenderer } from '../interfaces/i-type-renderer.js';
import type { ITypeScope } from '../interfaces/i-type-scope.js';
import type { ITypeScriptMember } from '../interfaces/i-typescript-member.js';

/**
 * Writes the SDK model's types as TypeScript: type expressions, model interfaces and params
 * interfaces.
 *
 * @remarks
 * Models are types only, never runtime classes, and their properties keep the wire casing (F21,
 * idioms). An optional property is `name?: T`; a nullable one is `T | null`; the two are independent,
 * as they are in the spec.
 *
 * F7's shapes, by the writer rule:
 * - an enum is a union of its members' literals (`'end_turn' | 'max_tokens'`) and a constant is its
 *   literal type (`'model'`), both written by `LiteralTypeService`;
 * - a declared model that is an enum, a constant, a primitive or an array is a type alias
 *   (`export type StopReason = …;`);
 * - an object with no properties and `additionalProperties` is a map, `Record<string, T>`; a declared
 *   map model is an interface of only the index signature;
 * - properties beside `additionalProperties` (D41) are the properties and then an index signature
 *   (`[k: string]: T`), written by `IndexSignatureService` and widened so it compiles under `strict`;
 *   `additionalProperties: false` writes none;
 * - an `allOf` composing declared models, and a part no object can merge (`unmergedTypes`), are
 *   written by `ComposedTypeService`: `interface X extends A, B` for a model whose composed models
 *   are all interfaces, else `A & B & { … } & (U)`;
 *
 * A model with a `param_model` is written as its params model in a request position (F7, F21), and
 * a model used on both sides as its Param form (TS-2), so every writing method takes the scope that
 * says where the type is written (`TypePositionService`); a declared model is written as its spec
 * authors it, in a response scope. A type for one side of the wire leaves out the other side's
 * fields at every depth (`TypePositionService.isPropertyWritten`; OD-6).
 *
 * An `x-stainless-empty-object` object is an interface of no properties, named like any nested type
 * (F19). The Go, Terraform and pagination fields change nothing here.
 */
export class TypeDeclarationService implements ITypeMemberWriter, ITypeRenderer {
  /**
   * @param parts - the services that write each kind of type, and name the model a reference is
   *   written as.
   */
  constructor(private readonly parts: ITypeDeclarationParts) {}

  /**
   * Writes a type reference as a TypeScript type expression.
   *
   * @param reference - the type to write.
   * @param scope - where the type is written, which says what a model is written as.
   * @returns the expression, for example `string`, `Account | null` or `Array<string>`.
   */
  renderType(reference: TypeReference, scope: ITypeScope): string {
    const type = this.renderNonNullableType(reference, scope);
    return reference.isNullable ? `${type} | null` : type;
  }

  /**
   * Declares a model: an exported interface of its properties, a type alias of the model an alias
   * model re-exports, or a type alias of its enum, constant, primitive or array type. A deprecated
   * model's doc comment carries `@deprecated` and its message. A model composing declared models
   * extends them when they are all interfaces, else it is a type alias of the intersection.
   *
   * @param model - the declared model.
   * @param scope - a response scope: a model is written as its spec authors it. Holds every declared
   *   model of the SDK model, which says what an interface can extend.
   * @returns the declaration, one member per property in spec order.
   * @throws UnwritableSdkModelException for a `nonObjectType` that is an inline object, which
   *   `ModelDefinitionService` never builds.
   */
  buildModelDeclaration(model: IModelDefinition, scope: ITypeScope): ITypeScriptDeclaration {
    const docComment = this.parts.sourceFileRendererService.buildDocComment(
      model.description,
      model.deprecation,
    );
    const { aliasOf, nonObjectType } = model;
    if (aliasOf !== null) {
      return this.buildTypeAlias(
        model.name,
        docComment,
        this.parts.typePositionService.qualifyModelName(aliasOf, scope),
      );
    }
    if (nonObjectType !== null) {
      if (!this.isTypeAliasType(nonObjectType)) {
        throw new UnwritableSdkModelException(
          typescriptTarget,
          `model ${model.name}`,
          'its non-object type is an inline object, which no model definition holds',
        );
      }
      return this.buildTypeAlias(model.name, docComment, this.renderType(nonObjectType, scope));
    }
    return this.buildObjectDeclaration(model.name, docComment, model, scope);
  }

  /**
   * Declares an object that may compose declared models: an interface with the models as its
   * `extends`, or a type alias of the intersection when an interface cannot extend them.
   *
   * @param name - the declared name.
   * @param docComment - the declaration's doc comment, or `null`.
   * @param source - the object's properties and the models it composes.
   * @param scope - where the object is written.
   * @returns the declaration.
   */
  buildObjectDeclaration(
    name: string,
    docComment: string | null,
    source: IComposedTypeSource,
    scope: ITypeScope,
  ): ITypeScriptDeclaration {
    const heritage = this.parts.composedTypeService.buildHeritage(source, scope);
    if (this.isComposed(source) && heritage === null) {
      return this.buildTypeAlias(name, docComment, this.renderComposedObject(source, scope));
    }
    return { ...this.buildInterface(name, docComment, this.buildMembers(source, scope)), heritage };
  }

  /**
   * Whether a declared model whose schema is not an object is written as a type alias: an enum, a
   * constant, a primitive, an array, a union, or another model. A schema that collapses to another
   * declared model (a lone `allOf` part, or an `anyOf` of the model and `null`) is written
   * `export type OnlyCard = Card` (M1b task 48), one rule for both. Stainless's form is UNCONFIRMED
   * (D38, open question Q33). For it: the published Anthropic SDK writes a config alias model so
   * (`MessageStreamEvent = RawMessageStreamEvent`), and only an alias carries `| null`. Against it,
   * for the lone `allOf`: an `allOf` with a model entry is observed as `interface X extends Model`
   * (TypeScript output observed; Q28), so `interface OnlyCard extends Card {}` is the other candidate,
   * for the user to choose.
   *
   * @param type - the model's `nonObjectType`.
   * @returns `true` for a type alias: every kind but an inline object.
   */
  isTypeAliasType(type: TypeReference): boolean {
    return type.kind !== TypeReferenceKind.object;
  }

  /**
   * Declares a method's response type under its inferred name: an interface for an object with
   * named properties only, else a type alias of the type. An object composing models or holding a
   * part no object can merge is a type alias of the intersection.
   *
   * @param name - the inferred name, for example `AccountListResponse`.
   * @param type - the response type, which is not a model.
   * @param scope - a response scope: a model is written as its own name.
   * @returns the declaration.
   */
  buildResponseDeclaration(
    name: string,
    type: TypeReference,
    scope: ITypeScope,
  ): ITypeScriptDeclaration {
    if (type.kind === TypeReferenceKind.object && this.isComposed(type)) {
      const nullable = type.isNullable ? ' | null' : '';
      const composed = this.renderComposedObject(type, scope);
      return this.buildTypeAlias(name, null, `${composed}${nullable}`);
    }
    if (this.isInterfaceResponse(type)) {
      return this.buildInterface(name, null, this.buildMembers(type, scope));
    }
    return this.buildTypeAlias(name, null, this.renderType(type, scope));
  }

  /** Whether a type composes declared models or holds a part no object can merge. */
  private isComposed(
    source: Pick<IComposedTypeSource, 'composedModels' | 'unmergedTypes'>,
  ): boolean {
    return source.composedModels.length > 0 || source.unmergedTypes.length > 0;
  }

  /**
   * Declares the namespace of a named type's nested types, as Stainless SDKs write them:
   * `export namespace AccountCreateParams { export interface Address {…} }`, used as
   * `AccountCreateParams.Address` (F7).
   *
   * @param rootName - the named type, for example `AccountCreateParams`.
   * @param holders - the properties, or the union, whose named inline objects are declared, at every
   *   depth.
   * @param scope - where the named type is written: its nested types' members are written in it.
   * @returns the namespace, or nothing when none holds a named object. A nested object an
   *   interface cannot hold, or one named like a model it uses, is listed by
   *   `TypeShapeService.listNestedShapes` first.
   */
  buildNestedNamespaces(
    rootName: string,
    holders: readonly INestedTypeHolder[],
    scope: ITypeScope,
  ): ITypeScriptDeclaration[] {
    return this.parts.nestedTypeDeclarationService.buildNestedNamespaces(
      rootName,
      holders,
      scope,
      this,
    );
  }

  /**
   * Reads a method's response type as what holds the inline objects its namespace declares: an
   * object's properties, a union itself (its inline object variants are nested types), or an array
   * itself (its inline item is the nested `<Response>Item`).
   *
   * @param responseType - the response type.
   * @param specPointer - the method's pointer, which locates a union's findings.
   * @returns the holders; none for any other type.
   */
  toResponseHolders(
    responseType: TypeReference,
    specPointer: string | null,
  ): readonly INestedTypeHolder[] {
    if (
      responseType.kind === TypeReferenceKind.union ||
      responseType.kind === TypeReferenceKind.array
    ) {
      return [{ type: responseType, specPointer }];
    }
    return responseType.kind === TypeReferenceKind.object ? responseType.properties : [];
  }

  /**
   * Reads a declared model as what holds the inline objects its namespace declares: its properties
   * and unmerged parts, or its non-object type.
   *
   * @param definition - the declared model, or one of its forms (its Param form, TS-2).
   * @returns the holders.
   */
  toModelHolders(definition: IModelDefinition): INestedTypeHolder[] {
    const { nonObjectType, specPointer } = definition;
    if (nonObjectType !== null) {
      return [{ type: nonObjectType, specPointer }];
    }
    return [
      ...definition.properties,
      ...definition.unmergedTypes.map((type) => ({ type, specPointer })),
    ];
  }

  /**
   * Whether a method whose body composes declared models has a required field among theirs, so its
   * params argument cannot be left out.
   *
   * @param composedModels - the models, `IMethodModel.paramsComposedModels`.
   * @param scope - a request scope: a composed model with a params model counts as that model.
   * @returns `true` when one of their fields is required.
   */
  hasRequiredComposedProperty(
    composedModels: readonly IModelTypeReference[],
    scope: ITypeScope,
  ): boolean {
    return this.parts.composedTypeService.hasRequiredProperty({ composedModels }, scope);
  }

  /**
   * Writes a type expression without its `| null`.
   */
  private renderNonNullableType(reference: TypeReference, scope: ITypeScope): string {
    const { literalTypeService, typePositionService } = this.parts;
    switch (reference.kind) {
      case TypeReferenceKind.primitive:
        return this.renderPrimitive(reference.primitive);
      case TypeReferenceKind.model:
        return typePositionService.qualifyModelName(
          typePositionService.resolveModelName(reference.name, scope),
          scope,
        );
      case TypeReferenceKind.array:
        return `${typePositionService.qualifyGlobalName(arrayTypeName, scope)}<${this.renderType(reference.items, scope)}>`;
      case TypeReferenceKind.object:
        return this.renderObjectReference(reference, scope);
      case TypeReferenceKind.enum:
        return literalTypeService.renderEnum(reference);
      case TypeReferenceKind.constant:
        return literalTypeService.renderConstant(reference);
      case TypeReferenceKind.union:
        return literalTypeService.renderUnion(reference, this, scope);
    }
  }

  /**
   * Writes an object: by its nested name when it has one (`AccountCreateParams.Address`), else
   * inline.
   */
  private renderObjectReference(reference: IObjectTypeReference, scope: ITypeScope): string {
    const { nestedName } = reference;
    if (nestedName === null) {
      return this.renderObject(reference, scope);
    }
    const [rootName, ...innerNames] = nestedName.parentNames;
    const qualifiedRoot =
      rootName === undefined
        ? []
        : [this.parts.typePositionService.qualifyModelName(rootName, scope)];
    return [...qualifiedRoot, ...innerNames, nestedName.name].join('.');
  }

  /**
   * Writes an inline object: its properties and their index signature, a map when it has only
   * `additionalProperties`, or the intersection when it composes declared models or holds a part no
   * object can merge.
   */
  private renderObject(reference: IObjectTypeReference, scope: ITypeScope): string {
    const { additionalProperties } = reference;
    if (additionalProperties !== null && this.parts.indexSignatureService.isMap(reference)) {
      return `${this.parts.typePositionService.qualifyGlobalName(mapTypeName, scope)}<string, ${this.renderType(additionalProperties, scope)}>`;
    }
    return this.parts.composedTypeService.renderComposed(
      reference,
      this.renderProperties(reference, scope),
      this,
      scope,
    );
  }

  /** {@inheritDoc ITypeMemberWriter.renderComposedObject} */
  renderComposedObject(source: IComposedTypeSource, scope: ITypeScope): string {
    const members = this.parts.nestedTypeDeclarationService.renderMembers(source, scope, this);
    return this.parts.composedTypeService.renderComposed(source, `{\n${members}\n}`, this, scope);
  }

  /** Writes properties as an object type: `{ id: string; name?: string; [k: string]: string; }`. */
  private renderProperties(source: IComposedTypeSource, scope: ITypeScope): string {
    return `{ ${this.buildMembers(source, scope)
      .map(({ code }) => code)
      .join(' ')} }`;
  }

  /**
   * Whether a response type is declared as an interface of its properties: a non-nullable object
   * that is not a map, composing no model and holding no part no object can merge; any other is a
   * type alias.
   *
   * @param type - the response type.
   * @returns `true` for an interface.
   */
  isInterfaceResponse(type: TypeReference): type is IObjectTypeReference {
    return (
      type.kind === TypeReferenceKind.object &&
      !type.isNullable &&
      !this.parts.indexSignatureService.isMap(type) &&
      type.composedModels.length === 0 &&
      type.unmergedTypes.length === 0
    );
  }

  /**
   * Writes a scalar as its TypeScript type. JSON has one number type, so integers are `number`. A
   * file, which only a multipart or binary request body holds (F15), is the runtime's `Uploadable`,
   * which the file holding it imports (`ResourceFileService`).
   */
  renderPrimitive(primitive: PrimitiveKind): string {
    switch (primitive) {
      case PrimitiveKind.string:
        return 'string';
      case PrimitiveKind.integer:
      case PrimitiveKind.number:
        return 'number';
      case PrimitiveKind.boolean:
        return 'boolean';
      case PrimitiveKind.unknown:
        return 'unknown';
      case PrimitiveKind.file:
        return 'Uploadable';
    }
  }

  /** {@inheritDoc ITypeMemberWriter.buildPropertyMember} */
  buildPropertyMember(property: IPropertyModel, scope: ITypeScope): ITypeScriptMember {
    const key = this.parts.typeScriptNamingService.toPropertyKey(property.wireName);
    const isOptionalInSharedType =
      scope.isSharedType && (property.isReadOnly || property.isWriteOnly);
    const optionalMarker = property.isRequired && !isOptionalInSharedType ? '' : '?';
    return {
      docComment: this.parts.sourceFileRendererService.buildDocComment(
        property.description,
        property.deprecation,
      ),
      code: `${key}${optionalMarker}: ${this.renderType(property.type, scope)};`,
    };
  }

  /** {@inheritDoc ITypeMemberWriter.buildMembers} */
  buildMembers(source: IComposedTypeSource, scope: ITypeScope): ITypeScriptMember[] {
    const { additionalProperties } = source;
    const { composedTypeService, indexSignatureService } = this.parts;
    return [
      ...source.properties
        .filter((property) => this.parts.typePositionService.isPropertyWritten(property, scope))
        .map((property) => this.buildPropertyMember(property, scope)),
      ...(additionalProperties === null
        ? []
        : [
            indexSignatureService.buildIndexSignature(
              additionalProperties,
              scope,
              composedTypeService.listPartMembers(source, scope),
              this,
            ),
          ]),
    ];
  }

  /**
   * Builds an exported type alias declaration.
   */
  private buildTypeAlias(
    name: string,
    docComment: string | null,
    initializer: string,
  ): ITypeScriptDeclaration {
    return {
      ...this.buildInterface(name, docComment, []),
      kind: TypeScriptDeclarationKind.typeAlias,
      initializer,
    };
  }

  /**
   * Builds an exported interface declaration.
   */
  private buildInterface(
    name: string,
    docComment: string | null,
    members: readonly ITypeScriptMember[],
  ): ITypeScriptDeclaration {
    return {
      kind: TypeScriptDeclarationKind.interface,
      name,
      isExported: true,
      docComment,
      heritage: null,
      members,
      initializer: null,
    };
  }

  /**
   * Declares `<Base>NonStreaming` or `<Base>Streaming`: `<Base>Base` with the discriminator fixed
   * (AN-M2b 10).
   *
   * @param name - the mode interface's name.
   * @param base - the split params types' base name.
   * @param member - the discriminator member, `stream?: false;` or `stream: true;`.
   * @returns the interface declaration.
   */
  buildModeInterface(name: string, base: string, member: string): ITypeScriptDeclaration {
    return {
      kind: TypeScriptDeclarationKind.interface,
      name,
      isExported: true,
      docComment: null,
      heritage: `${base}Base`,
      members: [{ docComment: null, code: member }],
      initializer: null,
    };
  }

  /**
   * Re-declares `<Base>NonStreaming` and `<Base>Streaming` in namespace `<Base>` through the file's
   * own module, as AN does for `MessageCreateParams` and Beta's (AN-M2b 10): first in the nested
   * types' namespace when it is `<Base>`, else in a namespace of their own, placed first.
   *
   * @param base - the split params types' base name.
   * @param nested - the params type's nested-type namespaces.
   * @param moduleAlias - the name the file imports itself as.
   * @returns the namespaces, with the two aliases.
   */
  addModeAliases(
    base: string,
    nested: readonly ITypeScriptDeclaration[],
    moduleAlias: string,
  ): ITypeScriptDeclaration[] {
    const aliases = ['NonStreaming', 'Streaming'].map((mode) => ({
      docComment: null,
      code: `export type ${base}${mode} = ${moduleAlias}.${base}${mode};`,
    }));
    const holder = nested.find(({ name }) => name === base) ?? {
      kind: TypeScriptDeclarationKind.typeNamespace,
      name: base,
      isExported: true,
      docComment: null,
      heritage: null,
      members: [],
      initializer: null,
    };
    return [
      { ...holder, members: [...aliases, ...holder.members] },
      ...nested.filter((declaration) => declaration !== holder),
    ];
  }
}
