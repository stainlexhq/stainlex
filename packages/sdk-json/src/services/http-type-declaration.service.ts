import {
  type IEnumTypeReference,
  type IModelDefinition,
  type IPropertyModel,
  type IParameterModel,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  type IDeclarationChildren,
  type ISdkJsonTypeDeclaration,
  sdkJsonHttpLanguage,
  toFieldDocumentation,
} from '@stainlex/writer-kit';

import { toHttpTypeText } from '../constants/http-type-text.constant.js';
import { toSchemaDeclarationPath } from '../constants/schema-declaration-path.constant.js';
import type { IHttpDeclarationWalk } from '../interfaces/i-http-declaration-walk.js';
import type { ObjectFields } from '../interfaces/i-object-fields.js';
import type { HttpObjectPartService } from './http-object-part.service.js';

/**
 * Declares types in HTTP terms for SDKJSON: a type's fields, a union's variants, an enum's values, each by the name it
 * has on the wire (F45, R59, M20 task 1572).
 *
 * @remarks
 * - **Shape.** The same flat map, paths, flags and constraints as the SDK languages' declarations
 *   (`DeclarationChildrenService`), so one reader shows them all. The node kinds, `HttpDecl…`, follow the other
 *   languages' pattern and are UNCONFIRMED against Stainless's.
 * - **Source.** The SDK model alone: there is no generated source to agree with. Fields keep its order, which is the
 *   shared field order.
 * - **Models.** A type that is a model SDKJSON holds names it and shares its children, so each model is declared once,
 *   and one that holds itself ends. Any other schema that is referred to is declared once too, and names itself in
 *   `schemaPath`, so the document grows with the spec and not with how often a schema is used (R76).
 */
export class HttpTypeDeclarationService {
  /**
   * @param httpObjectPartService - lists what an object has, the models it composes among it.
   */
  constructor(private readonly httpObjectPartService: HttpObjectPartService) {}

  /**
   * Declares a model.
   *
   * @param definition - the model.
   * @param path - the path of its declaration.
   * @param walk - the run, which receives the declaration.
   */
  addModel(definition: IModelDefinition, path: string, walk: IHttpDeclarationWalk): void {
    const { name, specPointer, nonObjectType, description, deprecation } = definition;
    const typeText = nonObjectType === null ? {} : { typeText: toHttpTypeText(nonObjectType) };
    this.addDeclaration(
      {
        kind: nonObjectType === null ? 'HttpDeclType' : 'HttpDeclTypeAlias',
        stainlessPath: path,
        ident: name,
        text: name,
        ...typeText,
        ...toFieldDocumentation(
          { wireName: name, specPointer, type: nonObjectType, description, deprecation },
          sdkJsonHttpLanguage,
        ),
        children: [],
      },
      walk,
      () => this.addDefinitionChildren(definition, path, walk),
    );
  }

  /**
   * Declares a field of an object or a parameter.
   *
   * @param field - the field.
   * @param parentPath - the path of what holds it.
   * @param walk - the run, which receives the declaration.
   * @param about - what else is known of it, such as how a parameter is written.
   * @returns its path.
   */
  addField(
    field: IPropertyModel | IParameterModel,
    parentPath: string,
    walk: IHttpDeclarationWalk,
    about: Partial<ISdkJsonTypeDeclaration> = {},
  ): string {
    const path = `${parentPath} > (property) ${field.wireName}`;
    const typeText = toHttpTypeText(field.type);
    this.addDeclaration(
      {
        kind: 'HttpDeclProperty',
        stainlessPath: path,
        ident: field.wireName,
        text: `${field.wireName}: ${typeText}`,
        typeText,
        optional: !field.isRequired,
        ...toFieldDocumentation(field, sdkJsonHttpLanguage),
        ...this.readReferenced(field, walk),
        ...readDirection(field),
        ...about,
        children: [],
      },
      walk,
      () => this.addChildren(field.type, path, walk),
    );
    return path;
  }

  /**
   * Declares a type that stands alone: a response, a variant.
   *
   * @param declaration - its path, its text and any other member of its own.
   * @param type - the type, or `null` when it has nothing below it.
   * @param walk - the run, which receives the declaration.
   * @returns its path.
   */
  addType(
    declaration: Pick<ISdkJsonTypeDeclaration, 'stainlessPath' | 'text'> &
      Partial<ISdkJsonTypeDeclaration>,
    type: TypeReference | null,
    walk: IHttpDeclarationWalk,
  ): string {
    const { stainlessPath: path } = declaration;
    this.addDeclaration({ kind: 'HttpDeclReference', children: [], ...declaration }, walk, () =>
      type === null ? { children: [] } : this.addChildren(type, path, walk),
    );
    return path;
  }

  /**
   * Puts a declaration in its place, before the ones below it, then completes it with their paths.
   *
   * @param declaration - the declaration, without what is below it.
   * @param walk - the run, which receives it.
   * @param addBelow - declares what is below it.
   */
  addDeclaration(
    declaration: ISdkJsonTypeDeclaration,
    walk: IHttpDeclarationWalk,
    addBelow: () => IDeclarationChildren,
  ): void {
    walk.types.set(declaration.stainlessPath, declaration);
    walk.types.set(declaration.stainlessPath, { ...declaration, ...addBelow() });
  }

  /** Declares what is below a type: fields, variants or values; for a model it names the model. */
  private addChildren(
    type: TypeReference,
    path: string,
    walk: IHttpDeclarationWalk,
  ): IDeclarationChildren {
    switch (type.kind) {
      case TypeReferenceKind.primitive:
      case TypeReferenceKind.constant:
        return { children: [] };
      case TypeReferenceKind.enum:
        return this.addValues(type, path, walk);
      case TypeReferenceKind.array:
        return this.addChildren(type.items, path, walk);
      case TypeReferenceKind.object:
        return this.addFields(type, path, walk);
      case TypeReferenceKind.union:
        return {
          children: this.addVariants(
            type.variants.map((variant) => variant.type),
            path,
            walk,
          ),
          childrenParentSchema: 'union',
        };
      case TypeReferenceKind.model:
        return this.addReferenced(type.name, path, walk);
    }
  }

  /** Names a model SDKJSON holds, or another schema that is declared once; either shares its children. */
  private addReferenced(
    name: string,
    path: string,
    walk: IHttpDeclarationWalk,
  ): IDeclarationChildren {
    const modelPath = walk.modelPaths.get(name);
    if (modelPath !== undefined) {
      walk.sharedChildren.set(path, `${modelPath} > (schema)`);
      return { children: [], modelPath };
    }
    const schemaPath = this.addSchema(name, walk);
    if (schemaPath === null) {
      return { children: [] };
    }
    walk.sharedChildren.set(path, schemaPath);
    return { children: [], schemaPath };
  }

  /**
   * Declares a schema that has no page of its own, once however often it is used: a model SDKJSON does not hold, or a
   * schema only an error or an envelope reaches (R76).
   *
   * @returns its path, or `null` when there is no such schema.
   */
  private addSchema(name: string, walk: IHttpDeclarationWalk): string | null {
    const path = toSchemaDeclarationPath(name);
    if (walk.types.has(path)) {
      return path;
    }
    const definition = walk.definitions.get(name);
    if (definition !== undefined) {
      this.addModel(definition, path, walk);
      return path;
    }
    const schema = walk.documentedSchemas.findSchema(name);
    if (schema === null) {
      return null;
    }
    this.addDeclaration(
      { kind: 'HttpDeclType', stainlessPath: path, ident: name, text: name, children: [] },
      walk,
      () => this.addChildren(schema.type, path, walk),
    );
    return path;
  }

  /** Declares what is below a model: the model it is an alias of, the type it stands for, or its fields. */
  private addDefinitionChildren(
    definition: IModelDefinition,
    path: string,
    walk: IHttpDeclarationWalk,
  ): IDeclarationChildren {
    const { aliasOf, nonObjectType } = definition;
    if (aliasOf !== null) {
      return this.addReferenced(aliasOf, path, walk);
    }
    return nonObjectType === null
      ? this.addFields(definition, path, walk)
      : this.addChildren(nonObjectType, path, walk);
  }

  /** Declares an object's fields, then the parts of it that are no fields; a map's are its values'. */
  private addFields(
    object: ObjectFields,
    path: string,
    walk: IHttpDeclarationWalk,
  ): IDeclarationChildren {
    const fields = this.httpObjectPartService.listFields(object, walk);
    const unmergedTypes = this.httpObjectPartService.listUnmergedTypes(object, walk);
    const { additionalProperties } = object;
    if (fields.length === 0 && unmergedTypes.length === 0 && additionalProperties !== null) {
      return this.addChildren(additionalProperties, path, walk);
    }
    return {
      children: [
        ...fields.map((field) => this.addField(field, path, walk)),
        ...this.addVariants(unmergedTypes, path, walk),
      ],
    };
  }

  /**
   * Declares the parts of the models an object composes that are no fields, such as a `oneOf`.
   *
   * @param composedModels - the models.
   * @param path - the object's path.
   * @param walk - the run, which receives the declarations.
   * @returns their paths.
   */
  addComposedParts(
    composedModels: ObjectFields['composedModels'],
    path: string,
    walk: IHttpDeclarationWalk,
  ): string[] {
    const types = this.httpObjectPartService.listUnmergedTypes(
      { composedModels, unmergedTypes: [] },
      walk,
    );
    return this.addVariants(types, path, walk);
  }

  /** Reads what a field takes from the schema it refers to, when that has no section of its own to say it. */
  private readReferenced(
    { type, description }: IPropertyModel | IParameterModel,
    walk: IHttpDeclarationWalk,
  ): Partial<ISdkJsonTypeDeclaration> {
    const schema =
      type.kind === TypeReferenceKind.model ? walk.documentedSchemas.findSchema(type.name) : null;
    return schema === null
      ? {}
      : {
          nullable: type.isNullable || schema.type.isNullable,
          docstring: description ?? schema.description ?? undefined,
        };
  }

  /** Declares the types a value may have, each by its text and its fields. */
  private addVariants(
    types: readonly TypeReference[],
    path: string,
    walk: IHttpDeclarationWalk,
  ): string[] {
    return types.map((type, index) => {
      const text = toHttpTypeText(type);
      return this.addType(
        { stainlessPath: `${path} > (variant) ${index}`, text, typeText: text },
        type,
        walk,
      );
    });
  }

  /** Declares an enum's values, as JSON writes them. */
  private addValues(
    { members }: IEnumTypeReference,
    path: string,
    walk: IHttpDeclarationWalk,
  ): IDeclarationChildren {
    const children = members.map(({ value, description, deprecation }, index) => {
      const text = JSON.stringify(value);
      return this.addType(
        {
          stainlessPath: `${path} > (member) ${index}`,
          text,
          typeText: text,
          docstring: description ?? undefined,
          deprecated: deprecation === '' ? true : (deprecation ?? undefined),
        },
        null,
        walk,
      );
    });
    return { children, childrenParentSchema: 'enum' };
  }
}

/** Reads which way a field travels; a parameter is always sent. */
function readDirection(
  field: IPropertyModel | IParameterModel,
): Pick<ISdkJsonTypeDeclaration, 'readOnly' | 'writeOnly'> {
  return 'isReadOnly' in field
    ? { readOnly: field.isReadOnly || undefined, writeOnly: field.isWriteOnly || undefined }
    : {};
}
