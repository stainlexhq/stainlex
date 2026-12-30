import {
  type IMethodModel,
  type IModelDefinition,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPropertyModel,
  type IResourceModel,
  type ISdkModel,
  type IUnionVariantModel,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import type { ITypeNameRenamer } from '../interfaces/i-type-name-renamer.js';

/** The inferred names a rename of declared models leaves as they are. */
const keepInferredName = (name: string): string => name;

/**
 * Renames declared models everywhere the SDK model names them, so a target writes a renamed copy
 * of the model (F7, F8): the part of honouring a `type_name` override that no language owns.
 *
 * @remarks
 * - The rename reaches every use: model references, aliases, `param_model` links, compositions,
 *   union variants named for the model, and the root of a nested name. The result is a pure
 *   function of the model and the renames, so a target may memoise it.
 * - Which name each model takes (the language's own `type_name`, cased by its own rules) is the
 *   target's: this service only applies the renames it is given.
 * - A target whose own casing spells the SDK model's names differently respells them all,
 *   inferred names too (`respellTypeNames`).
 */
export class ModelRenameService {
  /**
   * Renames the declared models, everywhere they are named.
   *
   * @param model - the SDK model.
   * @param renames - each renamed model's name, to its new name; models not in it keep theirs.
   * @returns the renamed model: the same model when `renames` is empty.
   */
  renameModels(model: ISdkModel, renames: ReadonlyMap<string, string>): ISdkModel {
    if (renames.size === 0) {
      return model;
    }
    return this.renameAll(model, {
      renameModelName: (name) => renames.get(name) ?? name,
      renameInferredName: keepInferredName,
    });
  }

  /**
   * Respells every type name the SDK model holds, declared and inferred alike, so a target whose
   * casing differs from the SDK model's writes its own spelling everywhere: the declared models, as
   * `renameModels` renames them, and each method's params, params base and response type names and
   * each part of a nested name.
   *
   * @remarks
   * A target calls it with a pure respelling of one name (Python's `id` words,
   * `PythonNamingService.respellIdWords`); TypeScript and Go do not call it.
   *
   * @param model - the SDK model.
   * @param respell - a type name's spelling in the target; a name it keeps is returned as it is.
   * @returns the respelled model.
   */
  respellTypeNames(model: ISdkModel, respell: (typeName: string) => string): ISdkModel {
    return this.renameAll(model, { renameModelName: respell, renameInferredName: respell });
  }

  /**
   * Names the params model of each model a method's request names, in its place (`param_model`, F7): in
   * its parameters, at every depth, and in the models its body composes. A declared model's own fields
   * and a response name what the spec names, as `ModelWireUseService.recordWireUse` counts them.
   *
   * @param method - a method of the SDK model.
   * @param models - the declared models, which hold the links.
   * @returns the method, the same object when no model has a params model.
   */
  nameParamsModels(method: IMethodModel, models: readonly IModelDefinition[]): IMethodModel {
    const paramsModelNames = new Map(
      models.flatMap(({ name, paramsModelName }): Array<[string, string]> =>
        paramsModelName === null ? [] : [[name, paramsModelName]],
      ),
    );
    if (paramsModelNames.size === 0) {
      return method;
    }
    const { parameters, paramsComposedModels } = this.renameMethod(method, {
      renameModelName: (name) => paramsModelNames.get(name) ?? name,
      renameInferredName: keepInferredName,
      isSpecNameKept: true,
    });
    return { ...method, parameters, paramsComposedModels };
  }

  /** Renames the models, resources and client methods, everywhere a name is held. */
  private renameAll(model: ISdkModel, renamer: ITypeNameRenamer): ISdkModel {
    return {
      ...model,
      models: model.models.map((definition) => this.renameModel(definition, renamer)),
      resources: model.resources.map((resource) => this.renameResource(resource, renamer)),
      client: {
        ...model.client,
        methods: model.client.methods.map((method) => this.renameMethod(method, renamer)),
      },
    };
  }

  /** Renames a model, the models it names, and the models its types name. */
  private renameModel(definition: IModelDefinition, renamer: ITypeNameRenamer): IModelDefinition {
    const rename = (name: string): string => renamer.renameModelName(name);
    return {
      ...definition,
      name: rename(definition.name),
      aliasOf: definition.aliasOf === null ? null : rename(definition.aliasOf),
      paramsModelName:
        definition.paramsModelName === null ? null : rename(definition.paramsModelName),
      properties: this.renameProperties(definition.properties, renamer),
      additionalProperties: this.renameNullable(definition.additionalProperties, renamer),
      composedModels: this.renameReferences(definition.composedModels, renamer),
      unmergedTypes: definition.unmergedTypes.map((type) => this.renameType(type, renamer)),
      nonObjectType: this.renameNullable(definition.nonObjectType, renamer),
    };
  }

  /** Renames the models a resource's methods name, at every depth. */
  private renameResource(resource: IResourceModel, renamer: ITypeNameRenamer): IResourceModel {
    return {
      ...resource,
      methods: resource.methods.map((method) => this.renameMethod(method, renamer)),
      subresources: resource.subresources.map((child) => this.renameResource(child, renamer)),
    };
  }

  /**
   * Renames the models a method's parameters, response, params composition and body model
   * name, and respells its inferred params, params base and response type names.
   */
  private renameMethod(method: IMethodModel, renamer: ITypeNameRenamer): IMethodModel {
    return {
      ...method,
      parameters: method.parameters.map((parameter) => ({
        ...parameter,
        type: this.renameType(parameter.type, renamer),
      })),
      responseType: this.renameNullable(method.responseType, renamer),
      pagination:
        method.pagination === null
          ? null
          : {
              ...method.pagination,
              itemType: this.renameType(method.pagination.itemType, renamer),
            },
      paramsComposedModels: this.renameReferences(method.paramsComposedModels, renamer),
      bodyModelName:
        method.bodyModelName === null ? null : renamer.renameModelName(method.bodyModelName),
      paramsTypeName: this.renameInferredNullable(method.paramsTypeName, renamer),
      responseTypeName: this.renameInferredNullable(method.responseTypeName, renamer),
      streaming:
        method.streaming === null
          ? null
          : {
              ...method.streaming,
              paramsBaseName: this.renameInferredNullable(method.streaming.paramsBaseName, renamer),
            },
    };
  }

  /** Respells an inferred type name that may be absent. */
  private renameInferredNullable(name: string | null, renamer: ITypeNameRenamer): string | null {
    return name === null ? null : renamer.renameInferredName(name);
  }

  /** Renames the models a type that may be absent names. */
  private renameNullable(
    type: TypeReference | null,
    renamer: ITypeNameRenamer,
  ): TypeReference | null {
    return type === null ? null : this.renameType(type, renamer);
  }

  /** Renames the models a type names, at every depth. */
  private renameType(type: TypeReference, renamer: ITypeNameRenamer): TypeReference {
    switch (type.kind) {
      case TypeReferenceKind.model:
        return this.renameReference(type, renamer);
      case TypeReferenceKind.array:
        return { ...type, items: this.renameType(type.items, renamer) };
      case TypeReferenceKind.object:
        return this.renameObject(type, renamer);
      case TypeReferenceKind.union:
        return {
          ...type,
          variants: type.variants.map((variant) => this.renameVariant(variant, renamer)),
        };
      case TypeReferenceKind.enum:
      case TypeReferenceKind.primitive:
      case TypeReferenceKind.constant:
        return type;
    }
  }

  /**
   * Renames the models an object names, and the root of its nested name when that is a model; the
   * nested name's other parts are respelled as inferred names.
   */
  private renameObject(
    type: IObjectTypeReference,
    renamer: ITypeNameRenamer,
  ): IObjectTypeReference {
    const { nestedName } = type;
    const [rootName, ...innerNames] = nestedName?.parentNames ?? [];
    return {
      ...type,
      properties: this.renameProperties(type.properties, renamer),
      additionalProperties: this.renameNullable(type.additionalProperties, renamer),
      composedModels: this.renameReferences(type.composedModels, renamer),
      unmergedTypes: type.unmergedTypes.map((unmerged) => this.renameType(unmerged, renamer)),
      nestedName:
        nestedName === null
          ? null
          : {
              ...nestedName,
              parentNames:
                rootName === undefined
                  ? []
                  : [
                      renamer.renameModelName(rootName),
                      ...innerNames.map((name) => renamer.renameInferredName(name)),
                    ],
              name: renamer.renameInferredName(nestedName.name),
              pathNames: nestedName.pathNames.map((name) => renamer.renameInferredName(name)),
            },
    };
  }

  /** Renames a variant's type, and its name when it is named for the model it is. */
  private renameVariant(
    variant: IUnionVariantModel,
    renamer: ITypeNameRenamer,
  ): IUnionVariantModel {
    const isModelNamed =
      variant.type.kind === TypeReferenceKind.model && variant.type.name === variant.name;
    return {
      ...variant,
      name: isModelNamed ? renamer.renameModelName(variant.name) : variant.name,
      type: this.renameType(variant.type, renamer),
    };
  }

  /** Renames a model reference, keeping the name the spec gives it where the renamer says so. */
  private renameReference(
    reference: IModelTypeReference,
    renamer: ITypeNameRenamer,
  ): IModelTypeReference {
    const name = renamer.renameModelName(reference.name);
    const isSpecNameAdded = renamer.isSpecNameKept === true && name !== reference.name;
    return isSpecNameAdded
      ? { ...reference, name, specModelName: reference.name }
      : { ...reference, name };
  }

  /** Renames some model references. */
  private renameReferences(
    references: readonly IModelTypeReference[],
    renamer: ITypeNameRenamer,
  ): IModelTypeReference[] {
    return references.map((reference) => this.renameReference(reference, renamer));
  }

  /** Renames the models some properties' types name. */
  private renameProperties(
    properties: readonly IPropertyModel[],
    renamer: ITypeNameRenamer,
  ): IPropertyModel[] {
    return properties.map((property) => ({
      ...property,
      type: this.renameType(property.type, renamer),
    }));
  }
}
