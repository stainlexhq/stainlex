import {
  type IModelDefinition,
  type IPropertyModel,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { IHttpDeclarationWalk } from '../interfaces/i-http-declaration-walk.js';
import type { ObjectFields } from '../interfaces/i-object-fields.js';

/**
 * Lists what an object has in HTTP terms, the models and schemas it composes with `allOf` among it (F45, M20 task 1572).
 *
 * @remarks
 * An SDK's type inherits from a model it composes. The HTTP pages show the object as it is sent, with every part in it.
 */
export class HttpObjectPartService {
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
      const part = this.findObject(name, walk);
      return part === null || composed.includes(name)
        ? []
        : this.listFields(part, walk, [...composed, name]);
    });
    const fields = new Map(
      [...inherited, ...object.properties].map((field) => [field.wireName, field]),
    );
    return [...fields.values()].map((field) =>
      required.includes(field.wireName) ? { ...field, isRequired: true } : field,
    );
  }

  /**
   * Lists the parts of an object that are no fields, such as a `oneOf`: those of the models it composes first, then its
   * own.
   *
   * @param object - the object.
   * @param walk - the run, whose models are composed.
   * @param composed - the models being read, so one that composes itself ends.
   * @returns the types.
   */
  listUnmergedTypes(
    object: Pick<ObjectFields, 'composedModels' | 'unmergedTypes'>,
    walk: IHttpDeclarationWalk,
    composed: readonly string[] = [],
  ): TypeReference[] {
    const inherited = object.composedModels.flatMap((model) => {
      const part = this.findObject(model.name, walk);
      if (composed.includes(model.name)) {
        return [];
      }
      return part === null
        ? [model]
        : this.listUnmergedTypes(part, walk, [...composed, model.name]);
    });
    return [...inherited, ...object.unmergedTypes];
  }

  /**
   * Finds the object a composed schema is: a model, or a schema the SDK does not declare, through its aliases.
   *
   * @param followed - the names followed so far, so a loop ends.
   * @returns the object; `null` for a type that is none, such as a union.
   */
  private findObject(
    name: string,
    walk: IHttpDeclarationWalk,
    followed: readonly string[] = [],
  ): ObjectFields | null {
    if (followed.includes(name)) {
      return null;
    }
    const names = [...followed, name];
    const definition = walk.definitions.get(name);
    return definition === undefined
      ? this.toObject(walk.documentedSchemas.findSchema(name)?.type ?? null, walk, names)
      : this.toModelObject(definition, walk, names);
  }

  /** Reads a model as an object: itself, the one it is an alias of, or the one its type refers to. */
  private toModelObject(
    definition: IModelDefinition,
    walk: IHttpDeclarationWalk,
    followed: readonly string[],
  ): ObjectFields | null {
    const { aliasOf, nonObjectType } = definition;
    if (nonObjectType !== null) {
      return this.toObject(nonObjectType, walk, followed);
    }
    return aliasOf === null ? definition : this.findObject(aliasOf, walk, followed);
  }

  /** Reads a type as an object: itself, or the one it refers to. */
  private toObject(
    type: TypeReference | null,
    walk: IHttpDeclarationWalk,
    followed: readonly string[],
  ): ObjectFields | null {
    if (type?.kind === TypeReferenceKind.model) {
      return this.findObject(type.name, walk, followed);
    }
    return type?.kind === TypeReferenceKind.object ? type : null;
  }
}
