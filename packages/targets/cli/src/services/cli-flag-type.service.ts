import {
  type IArrayTypeReference,
  type IMethodModel,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IParameterModel,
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

/** The Go type of a number, which is sent with the digits it is typed with. */
const numberType = 'requestflag.NumberValue';

/** The Go type of each scalar; an unknown value has none of its own. */
const scalarTypes: ReadonlyMap<PrimitiveKind, string> = new Map([
  [PrimitiveKind.string, 'string'],
  [PrimitiveKind.file, 'string'],
  [PrimitiveKind.integer, 'int64'],
  [PrimitiveKind.number, numberType],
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
const singleTypes: readonly string[] = [...textTypes, 'int64', numberType, 'bool'];

/**
 * Picks the Go type of a request flag from its schema (F30, M10 task 807; design §3.3), among those
 * `requestflag.FlagValue` lists.
 *
 * @remarks
 * - **A pointer means nullable**, not optional: the runtime reads `null` in a pointer flag as JSON null,
 *   and an unset flag of any type is left out of the request.
 * - **A union** is its variants' common type, text when each is a kind of text, else `any`, which YAML
 *   gives the type it is written as.
 * - **A list of files** is a list of paths, even when a file in it may be null: a path is always text, and
 *   null among files names nothing to send.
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
    const goType = this.toGoType(type, model, []);
    return goType.startsWith('[]') && this.isFileType(type, model) ? '[]string' : goType;
  }

  /**
   * Picks the type of a path parameter's flag: that of the argument the Go SDK's method takes, so a number is
   * a `float64`.
   *
   * @param type - the parameter's type.
   * @param model - the SDK model.
   * @returns the type argument of `requestflag.Flag`.
   */
  toPathFlagType(type: TypeReference, model: ISdkModel): string {
    const goType = this.toFlagType(type, model);
    return goType === numberType ? 'float64' : goType;
  }

  /**
   * Whether a type is a list that may itself be null, through the models it names and as a variant of a
   * union.
   *
   * @param type - the parameter's type.
   * @param model - the SDK model.
   * @returns whether the flag's `null` stands for no list at all.
   */
  isNullableList(type: TypeReference, model: ISdkModel): boolean {
    return this.toFlagType(type, model).startsWith('[]') && this.holdsNull(type, model, []);
  }

  /**
   * Lists the values the spec gives for a type, or for each element of a list, through the models it names. A
   * union has them when each of its variants does.
   *
   * @param type - the parameter's or property's type.
   * @param model - the SDK model.
   * @returns the values as a user types them, each once; empty when the type takes any value.
   */
  listAllowedValues(type: TypeReference, model: ISdkModel): string[] {
    const resolved = this.resolveAlias(type, model);
    const element = resolved.kind === TypeReferenceKind.array ? resolved.items : resolved;
    return [...new Set(this.listValues(element, model, []))];
  }

  /**
   * The Go type of a constant's value.
   *
   * @param value - the value.
   * @returns its scalar type.
   */
  toConstantType(value: string | number | boolean): string {
    if (typeof value === 'number') {
      return Number.isInteger(value) ? 'int64' : numberType;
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
    const wholeBody = this.findWholeBody(method);
    const wholeObject = wholeBody && this.resolveObject(wholeBody.type, model);
    const modelNames = [
      method.bodyModelName,
      ...method.paramsComposedModels.map(({ name }) => name),
    ];
    return (
      (wholeObject !== undefined && wholeObject.additionalProperties !== null) ||
      model.models.some(
        ({ additionalProperties, name }) =>
          additionalProperties !== null && modelNames.includes(name),
      )
    );
  }

  /**
   * Whether the spec says a method's body takes no field it does not name (`additionalProperties: false`):
   * on the body, the model it is, or one it composes. A body that says nothing is not closed (ruling R52).
   *
   * @param method - the method.
   * @param model - the SDK model.
   * @returns whether a key with no flag is refused.
   */
  refusesExtraFields(method: IMethodModel, model: ISdkModel): boolean {
    const wholeBody = this.findWholeBody(method);
    const modelNames = [
      method.bodyModelName,
      ...method.paramsComposedModels.map(({ name }) => name),
    ];
    return (
      method.isBodyClosed ||
      (wholeBody !== undefined && this.resolveObject(wholeBody.type, model)?.isClosed === true) ||
      model.models.some(({ isClosed, name }) => isClosed && modelNames.includes(name))
    );
  }

  /** The parameter that holds a body sent whole. */
  private findWholeBody({
    bodyParameterName,
    parameters,
  }: IMethodModel): IParameterModel | undefined {
    return parameters.find(
      ({ location, name }) => location === ParameterLocation.body && name === bodyParameterName,
    );
  }

  /** The object a type is, or the declared model it names; `undefined` for any other type. */
  private resolveObject(
    type: TypeReference,
    model: ISdkModel,
  ): Pick<IObjectTypeReference, 'additionalProperties' | 'isClosed'> | undefined {
    const resolved = this.resolveAlias(type, model);
    if (resolved.kind === TypeReferenceKind.model) {
      return model.models.find(({ name }) => name === resolved.name);
    }
    return resolved.kind === TypeReferenceKind.object ? resolved : undefined;
  }

  /** Whether `null` is a value of a type, or of the model or a union variant it is. */
  private holdsNull(
    type: TypeReference,
    model: ISdkModel,
    enteredModels: readonly string[],
  ): boolean {
    if ('isNullable' in type && type.isNullable) {
      return true;
    }
    if (type.kind === TypeReferenceKind.union) {
      return type.variants.some((variant) => this.holdsNull(variant.type, model, enteredModels));
    }
    return (
      type.kind === TypeReferenceKind.model &&
      !enteredModels.includes(type.name) &&
      model.models
        .filter(({ name }) => name === type.name)
        .some(
          ({ nonObjectType }) =>
            nonObjectType !== null &&
            this.holdsNull(nonObjectType, model, [...enteredModels, type.name]),
        )
    );
  }

  /** The values of an enum, a constant, a model of either, or a union of such types; empty for any other type. */
  private listValues(
    type: TypeReference,
    model: ISdkModel,
    enteredModels: readonly string[],
  ): string[] {
    if (type.kind === TypeReferenceKind.enum) {
      return type.members.map(({ value }) => String(value));
    }
    if (type.kind === TypeReferenceKind.constant) {
      return [String(type.value)];
    }
    if (type.kind === TypeReferenceKind.union) {
      return this.listVariantValues(type, model, enteredModels);
    }
    return type.kind === TypeReferenceKind.model && !enteredModels.includes(type.name)
      ? this.listModelValues(type.name, model, enteredModels)
      : [];
  }

  /** The values of a union's variants, when each has some. */
  private listVariantValues(
    { variants }: IUnionTypeReference,
    model: ISdkModel,
    enteredModels: readonly string[],
  ): string[] {
    const variantValues = variants
      .filter(({ excludedTargets }) => !isExcludedFromCli(excludedTargets))
      .map(({ type }) => this.listValues(type, model, enteredModels));
    return variantValues.every((values) => values.length > 0) ? variantValues.flat() : [];
  }

  /** The values of a declared model that is no object. */
  private listModelValues(
    name: string,
    model: ISdkModel,
    enteredModels: readonly string[],
  ): string[] {
    const type = model.models.find((definition) => definition.name === name)?.nonObjectType ?? null;
    return type === null ? [] : this.listValues(type, model, [...enteredModels, name]);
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
