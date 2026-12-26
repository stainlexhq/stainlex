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
import type { IHttpDeclarationWalk } from '../interfaces/i-http-declaration-walk.js';
import type { ObjectFields } from '../interfaces/i-object-fields.js';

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
 *   and one that holds itself ends.
 */
export class HttpTypeDeclarationService {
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
      () => this.addDefinitionChildren(definition, path, walk, [name]),
    );
  }

  /**
   * Declares a field of an object or a parameter.
   *
   * @param field - the field.
   * @param parentPath - the path of what holds it.
   * @param walk - the run, which receives the declaration.
   * @param trail - the models being written out, so one that holds itself ends.
   * @returns its path.
   */
  addField(
    field: IPropertyModel | IParameterModel,
    parentPath: string,
    walk: IHttpDeclarationWalk,
    trail: readonly string[] = [],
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
        children: [],
      },
      walk,
      () => this.addChildren(field.type, path, walk, trail),
    );
    return path;
  }

  /**
   * Declares a type that stands alone: a response, a variant.
   *
   * @param declaration - its path, its text and any other member of its own.
   * @param type - the type, or `null` when it has nothing below it.
   * @param walk - the run, which receives the declaration.
   * @param trail - the models being written out.
   * @returns its path.
   */
  addType(
    declaration: Pick<ISdkJsonTypeDeclaration, 'stainlessPath' | 'text'> &
      Partial<ISdkJsonTypeDeclaration>,
    type: TypeReference | null,
    walk: IHttpDeclarationWalk,
    trail: readonly string[] = [],
  ): string {
    const { stainlessPath: path } = declaration;
    this.addDeclaration({ kind: 'HttpDeclReference', children: [], ...declaration }, walk, () =>
      type === null ? { children: [] } : this.addChildren(type, path, walk, trail),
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
    trail: readonly string[],
  ): IDeclarationChildren {
    switch (type.kind) {
      case TypeReferenceKind.primitive:
      case TypeReferenceKind.constant:
        return { children: [] };
      case TypeReferenceKind.enum:
        return this.addValues(type, path, walk);
      case TypeReferenceKind.array:
        return this.addChildren(type.items, path, walk, trail);
      case TypeReferenceKind.object:
        return this.addFields(type, path, walk, trail);
      case TypeReferenceKind.union:
        return {
          children: this.addVariants(
            type.variants.map((variant) => variant.type),
            path,
            walk,
            trail,
          ),
          childrenParentSchema: 'union',
        };
      case TypeReferenceKind.model:
        return this.addReferenced(type.name, path, walk, trail);
    }
  }

  /** Names a model SDKJSON holds, or writes out one it does not hold, unless it is being written already. */
  private addReferenced(
    name: string,
    path: string,
    walk: IHttpDeclarationWalk,
    trail: readonly string[],
  ): IDeclarationChildren {
    const modelPath = walk.modelPaths.get(name);
    if (modelPath !== undefined) {
      walk.sharedChildren.set(path, `${modelPath} > (schema)`);
      return { children: [], modelPath };
    }
    const definition = walk.definitions.get(name);
    return definition === undefined || trail.includes(name)
      ? { children: [] }
      : this.addDefinitionChildren(definition, path, walk, [...trail, name]);
  }

  /** Declares what is below a model: the model it is an alias of, the type it stands for, or its fields. */
  private addDefinitionChildren(
    definition: IModelDefinition,
    path: string,
    walk: IHttpDeclarationWalk,
    trail: readonly string[],
  ): IDeclarationChildren {
    const { aliasOf, nonObjectType } = definition;
    if (aliasOf !== null) {
      return this.addReferenced(aliasOf, path, walk, trail);
    }
    return nonObjectType === null
      ? this.addFields(definition, path, walk, trail)
      : this.addChildren(nonObjectType, path, walk, trail);
  }

  /** Declares an object's fields, then the parts of it that are no fields; a map's are its values'. */
  private addFields(
    object: ObjectFields,
    path: string,
    walk: IHttpDeclarationWalk,
    trail: readonly string[],
  ): IDeclarationChildren {
    const fields = this.listFields(object, walk);
    const { additionalProperties, unmergedTypes } = object;
    if (fields.length === 0 && unmergedTypes.length === 0 && additionalProperties !== null) {
      return this.addChildren(additionalProperties, path, walk, trail);
    }
    return {
      children: [
        ...fields.map((field) => this.addField(field, path, walk, trail)),
        ...this.addVariants(unmergedTypes, path, walk, trail),
      ],
    };
  }

  /**
   * Lists an object's fields, those of the models it composes first; its own win over one of the same name.
   *
   * @param object - the object.
   * @param walk - the run, whose models are composed.
   * @param composed - the models being read, so one that composes itself ends.
   * @returns the fields.
   */
  listFields(
    object: Pick<ObjectFields, 'properties' | 'composedModels' | 'objectConstraints'>,
    walk: IHttpDeclarationWalk,
    composed: readonly string[] = [],
  ): IPropertyModel[] {
    const required = object.objectConstraints?.composedRequired ?? [];
    const inherited = object.composedModels.flatMap(({ name }) => {
      const definition = walk.definitions.get(name);
      return definition === undefined || composed.includes(name)
        ? []
        : this.listFields(definition, walk, [...composed, name]);
    });
    const fields = new Map(
      [...inherited, ...object.properties].map((field) => [field.wireName, field]),
    );
    return [...fields.values()].map((field) =>
      required.includes(field.wireName) ? { ...field, isRequired: true } : field,
    );
  }

  /** Declares the types a value may have, each by its text and its fields. */
  private addVariants(
    types: readonly TypeReference[],
    path: string,
    walk: IHttpDeclarationWalk,
    trail: readonly string[],
  ): string[] {
    return types.map((type, index) => {
      const text = toHttpTypeText(type);
      return this.addType(
        { stainlessPath: `${path} > (variant) ${index}`, text, typeText: text },
        type,
        walk,
        trail,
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
