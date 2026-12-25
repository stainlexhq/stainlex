import {
  type IArrayTypeReference,
  type IMethodModel,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPrimitiveTypeReference,
  type IPropertyModel,
  type ISdkModel,
  type IUnionTypeReference,
  ParameterLocation,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { isExcludedFromCli } from '../constants/cli-written-scope.constant.js';

/** The Go type of a value of any type, read as YAML or JSON. */
const anyType = 'any';

/** The Go type of an object, read as YAML or JSON. */
const objectType = 'map[string]any';

/** The Go type of each scalar; an unknown value has none of its own. */
const scalarTypes: ReadonlyMap<PrimitiveKind, string> = new Map([
  [PrimitiveKind.string, 'string'],
  [PrimitiveKind.file, 'string'],
  [PrimitiveKind.integer, 'int64'],
  [PrimitiveKind.number, 'float64'],
  [PrimitiveKind.boolean, 'bool'],
]);

/** The Go type of a string in a format the runtime reads in several layouts and sends in one. */
const temporalTypes: ReadonlyMap<string, string> = new Map([
  ['date-time', 'requestflag.DateTimeValue'],
  ['date', 'requestflag.DateValue'],
  ['time', 'requestflag.TimeValue'],
]);

/** The types sent as text. */
const textTypes: readonly string[] = ['string', ...temporalTypes.values()];

/** The types with a nullable, pointer form and a typed list form (`requestflag.FlagValue`). */
const singleTypes: readonly string[] = [...textTypes, 'int64', 'float64', 'bool'];

/**
 * Picks the Go type of a request flag from its schema (F30, M10 task 807; design §3.3), among those
 * `requestflag.FlagValue` lists.
 *
 * @remarks
 * - **A pointer means nullable**, not optional: the runtime reads `null` in a pointer flag as JSON null,
 *   and an unset flag of any type is left out of the request.
 * - **A union** is its variants' common type, text when each is a kind of text, else `any`, which YAML
 *   gives the type it is written as.
 * - An enum takes any value of its scalar: enums are open (F7, F19).
 */
export class CliFlagTypeService {
  /**
   * Picks the type.
   *
   * @param type - the parameter's or property's type.
   * @param model - the SDK model, which declares the models a type names.
   * @returns the type argument of `requestflag.Flag`, for example `*string` or `[]map[string]any`.
   */
  toFlagType(type: TypeReference, model: ISdkModel): string {
    return this.toGoType(type, model, []);
  }

  /**
   * The Go type of a constant's value.
   *
   * @param value - the value.
   * @returns its scalar type.
   */
  toConstantType(value: string | number | boolean): string {
    if (typeof value === 'number') {
      return Number.isInteger(value) ? 'int64' : 'float64';
    }
    return typeof value === 'boolean' ? 'bool' : 'string';
  }

  /**
   * Whether a type is a file, or a list of files.
   *
   * @param type - the type.
   * @param model - the SDK model.
   * @returns whether a flag of it names files.
   */
  isFileType(type: TypeReference, model: ISdkModel): boolean {
    const resolved = this.resolveAlias(type, model);
    const element =
      resolved.kind === TypeReferenceKind.array
        ? this.resolveAlias(resolved.items, model)
        : resolved;
    return element.kind === TypeReferenceKind.primitive && element.primitive === PrimitiveKind.file;
  }

  /**
   * Lists the fields an inner flag can set: the properties of an object, or of a list's object items,
   * those of the models it composes included.
   *
   * @param type - the outer flag's type.
   * @param model - the SDK model.
   * @returns the properties a request sends, each name once; none for a type with no known field.
   */
  listInnerFields(type: TypeReference, model: ISdkModel): IPropertyModel[] {
    const resolved = this.resolveAlias(type, model);
    const holder =
      resolved.kind === TypeReferenceKind.array
        ? this.resolveAlias(resolved.items, model)
        : resolved;
    return this.listObjectFields(holder, model);
  }

  /**
   * Lists the properties of an object a request sends: neither read-only, nor skipped for the CLI or the
   * Go SDK (M10 plan, M8 task 733 review).
   *
   * @param type - an object, or a declared model.
   * @param model - the SDK model.
   * @returns its own properties, then its composed models', each name once.
   */
  listObjectFields(type: TypeReference, model: ISdkModel): IPropertyModel[] {
    const fields = new Map<string, IPropertyModel>();
    for (const property of this.listOwnAndComposed(type, model, [])) {
      if (!fields.has(property.wireName)) {
        fields.set(property.wireName, property);
      }
    }
    return [...fields.values()].filter(
      ({ excludedTargets, isReadOnly }) => !isReadOnly && !isExcludedFromCli(excludedTargets),
    );
  }

  /**
   * Whether a method's body takes fields the spec does not name (`additionalProperties`): the body itself,
   * the model it is, or one it composes.
   *
   * @param method - the method.
   * @param model - the SDK model.
   * @returns whether a key with no flag can be sent.
   */
  allowsExtraFields(method: IMethodModel, model: ISdkModel): boolean {
    const wholeBody = method.parameters.find(
      ({ location, name }) =>
        location === ParameterLocation.body && name === method.bodyParameterName,
    );
    const modelNames = [
      method.bodyModelName,
      ...method.paramsComposedModels.map(({ name }) => name),
    ];
    return (
      (wholeBody !== undefined && this.isOpenObject(wholeBody.type, model)) ||
      model.models.some(
        ({ additionalProperties, name }) =>
          additionalProperties !== null && modelNames.includes(name),
      )
    );
  }

  /** Whether a type is an object with `additionalProperties`. */
  private isOpenObject(type: TypeReference, model: ISdkModel): boolean {
    const resolved = this.resolveAlias(type, model);
    const holder =
      resolved.kind === TypeReferenceKind.model
        ? model.models.find(({ name }) => name === resolved.name)
        : resolved;
    return (
      holder !== undefined &&
      'additionalProperties' in holder &&
      holder.additionalProperties !== null
    );
  }

  /** Every property of an object: its own, then its composed models', which may compose others. */
  private listOwnAndComposed(
    type: TypeReference,
    model: ISdkModel,
    enteredModels: readonly string[],
  ): IPropertyModel[] {
    if (type.kind === TypeReferenceKind.model) {
      const definition = model.models.find(({ name }) => name === type.name);
      return definition === undefined || enteredModels.includes(type.name)
        ? []
        : this.joinComposed(definition, model, [...enteredModels, type.name]);
    }
    return type.kind === TypeReferenceKind.object
      ? this.joinComposed(type, model, enteredModels)
      : [];
  }

  /** The properties of an object, then of each model it composes. */
  private joinComposed(
    { composedModels, properties }: Pick<IObjectTypeReference, 'composedModels' | 'properties'>,
    model: ISdkModel,
    enteredModels: readonly string[],
  ): IPropertyModel[] {
    return [
      ...properties,
      ...composedModels.flatMap((composed) =>
        this.listOwnAndComposed(composed, model, enteredModels),
      ),
    ];
  }

  /** Follows a declared model that is no object to its type; any other type is returned as it is. */
  private resolveAlias(type: TypeReference, model: ISdkModel): TypeReference {
    const followed = new Set<string>();
    let current = type;
    while (current.kind === TypeReferenceKind.model && !followed.has(current.name)) {
      const { name } = current;
      followed.add(name);
      current =
        model.models.find((definition) => definition.name === name)?.nonObjectType ?? current;
    }
    return current;
  }

  /** The type; a model met again inside itself is `any`, which ends a recursive one. */
  private toGoType(
    type: TypeReference,
    model: ISdkModel,
    enteredModels: readonly string[],
  ): string {
    switch (type.kind) {
      case TypeReferenceKind.primitive:
        return this.toNullableType(this.toScalarType(type), type.isNullable);
      case TypeReferenceKind.enum:
        return this.toNullableType(
          this.toScalarType({ format: null, primitive: type.primitive }),
          type.isNullable,
        );
      case TypeReferenceKind.constant:
        return this.toNullableType(this.toConstantType(type.value), type.isNullable);
      case TypeReferenceKind.object:
        return objectType;
      case TypeReferenceKind.array:
        return this.toListType(type, model, enteredModels);
      case TypeReferenceKind.union:
        return this.toUnionType(type, model, enteredModels);
      case TypeReferenceKind.model:
        return this.toModelType(type, model, enteredModels);
    }
  }

  /** A scalar's type, by its format when the runtime knows it. */
  private toScalarType({
    format,
    primitive,
  }: Pick<IPrimitiveTypeReference, 'format' | 'primitive'>): string {
    const temporalType =
      primitive === PrimitiveKind.string && format !== null ? temporalTypes.get(format) : undefined;
    return temporalType ?? scalarTypes.get(primitive) ?? anyType;
  }

  /** The pointer form of a nullable scalar; an object, a list and `any` hold null as they are. */
  private toNullableType(goType: string, isNullable: boolean): string {
    return isNullable && singleTypes.includes(goType) ? `*${goType}` : goType;
  }

  /** A list's type: typed for scalars and objects, else a list of `any`. */
  private toListType(
    { items }: IArrayTypeReference,
    model: ISdkModel,
    enteredModels: readonly string[],
  ): string {
    const itemType = this.toGoType(items, model, enteredModels);
    return singleTypes.includes(itemType) || itemType === objectType
      ? `[]${itemType}`
      : `[]${anyType}`;
  }

  /** The one type a union's variants share, or `any`. */
  private toUnionType(
    { isNullable, variants }: IUnionTypeReference,
    model: ISdkModel,
    enteredModels: readonly string[],
  ): string {
    const variantTypes = variants
      .filter(({ excludedTargets }) => !isExcludedFromCli(excludedTargets))
      .map(({ type }) => this.toGoType(type, model, enteredModels));
    const isAnyNullable = isNullable || variantTypes.some((goType) => goType.startsWith('*'));
    const [first = anyType, ...others] = new Set(
      variantTypes.map((goType) => goType.replace(/^\*/u, '')),
    );
    if (others.length === 0) {
      return this.toNullableType(first, isAnyNullable);
    }
    const isText = [first, ...others].every((goType) => textTypes.includes(goType));
    return this.toNullableType(isText ? 'string' : anyType, isAnyNullable);
  }

  /** A declared model's type: an object's, or that of what it names. */
  private toModelType(
    { isNullable, name }: IModelTypeReference,
    model: ISdkModel,
    enteredModels: readonly string[],
  ): string {
    const definition = model.models.find((candidate) => candidate.name === name);
    if (definition === undefined || enteredModels.includes(name)) {
      return anyType;
    }
    return definition.nonObjectType === null
      ? objectType
      : this.toNullableType(
          this.toGoType(definition.nonObjectType, model, [...enteredModels, name]),
          isNullable,
        );
  }
}
