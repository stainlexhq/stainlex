import {
  type IArrayTypeReference,
  type IConstantTypeReference,
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPrimitiveTypeReference,
  type IUnionTypeReference,
  ModelWireUse,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IUnwritableShapeRow, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { findListParamHead } from '../constants/list-param-heads.constant.js';
import { pythonImports } from '../constants/python-imports.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import {
  pythonTypeByPrimitive,
  toLiteralAnnotation,
} from '../constants/written-primitives.constant.js';
import { pythonTypeRefusalRows as typeRows } from '../constants/python-type-refusal-rows.constant.js';
import { PythonTypeSide } from '../enums/python-type-side.enum.js';
import type { IPythonAnnotation } from '../interfaces/i-python-annotation.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IPythonTypeScope } from '../interfaces/i-python-type-scope.js';
import type { PythonLayoutService } from './python-layout.service.js';
import type { PythonNamingService } from './python-naming.service.js';

/** The OpenAPI string format written as a `datetime` (python-output-observed-v1.md, topic 5). */
const dateTimeFormat = 'date-time';

/** The string format written as a `date`, in a param and an argument only (task 477). */
const dateFormat = 'date';

/** The `PropertyInfo` format a date-time param is sent in (`A _utils/_transform.py:41-44@40155da`). */
const dateTimeParamText = 'Annotated[Union[str, datetime], PropertyInfo(format="iso8601")]';

/** The `PropertyInfo` format a date param is sent in (`O types/schedule_for_stop_retrieve_params.py:15@b90fe1f`). */
const dateParamText = 'Annotated[Union[str, datetime.date], PropertyInfo(format="iso8601")]';

/**
 * Writes the Python annotation of an SDK model type, for a response model, a params type or a
 * method argument, and finds the inline objects a type declares as classes of their own.
 *
 * @remarks
 * Each form is the observed one (`wiki/03-stainless-reference/python-output-observed-v1.md`,
 * topic 5):
 * - a scalar is `str`, `int`, `float` or `bool`; `date-time` is `datetime` in a model
 *   (`A types/model_info.py:4,20@40155da`) and `Annotated[Union[str, datetime],
 *   PropertyInfo(format="iso8601")]` in a param (`O types/arrival_and_departure_list_params.py:21@b90fe1f`);
 *   `date` is `Annotated[Union[str, datetime.date], PropertyInfo(format="iso8601")]` in a param, the
 *   `datetime` module imported whole (`O types/schedule_for_stop_retrieve_params.py:5,15@b90fe1f`),
 *   and `Union[str, date]` in an argument (`O resources/schedule_for_stop.py:6,51@b90fe1f`); both
 *   pinned instances are a field named `date` and not nullable, so whether another name, or a
 *   nullable date (`Optional[...]` of the same form), takes the same form is UNCONFIRMED; a schema-less value is `object`;
 * - a nullable type is `Optional[T]`;
 * - an enum or a constant is `Literal[...]`;
 * - a list is `List[T]` in a model; in a param, a list of strings is `SequenceNotStr[str]`
 *   (`A types/completion_create_params.py:59@40155da`); a list of objects, maps, object models or a
 *   union model of object models is `Iterable[T]` (`A types/message_create_params.py:45,200@40155da`,
 *   `A types/memory_tool_20250818_param.py:33@40155da`); a list of literals, or of a model aliasing
 *   scalars or literals, is `List[T]` (`A types/code_execution_tool_20250522_param.py:22@40155da`;
 *   `A types/completion_create_params.py:100@40155da` with
 *   `A types/anthropic_beta_param.py:10@40155da`); a list of an inline union takes the container its
 *   variants agree on (`findListParamHead`, task 480);
 * - a map is `Dict[str, T]`; in a param, an object with properties and a map is its nested name, the
 *   alias `PythonClassService.renderNestedTypes` declares (`A types/tool_param.py:30,34@40155da`);
 * - a file is `FileTypes`, a list of files `SequenceNotStr[FileTypes]`, in a param and an argument
 *   (`A types/beta/file_upload_params.py:11@40155da`, `A types/beta/skill_create_params.py:23@40155da`);
 * - a union is `Union[...]`, wrapped as `Annotated[Union[...], PropertyInfo(discriminator="…")]` in a
 *   model when it has a discriminator (`A types/content_block.py:23-37@40155da`), and plain in a param
 *   (`A types/tool_choice_param.py@40155da`);
 * - a declared model is its class, imported from its module, and its `…Param` twin in a param.
 *
 * A method argument is typed as its params field is (`I resources/rerankings.py:50-56@12b6674`
 * against `I types/reranking_create_params.py@12b6674`), with two differences: a date-time is
 * `Union[str, datetime]` (`O resources/arrival_and_departure.py:105@b90fe1f`), and an inline object
 * is its params module's class, the module imported by name
 * (`Optional[reranking_create_params.ChunkingOptions]`, `I resources/rerankings.py:10,56@12b6674`).
 *
 * Every other shape throws `UnwritableSdkModelException`, which the scope check turns into
 * `Unsupported/NotYetWritten` before the writer runs: an auto-filled `x-stainless-const`, the `date`
 * format in a model or inside an inline object, a map or a union of a param or an argument (task 477
 * review I1 and round 2), a file in a model, an inline object with no nested name, an object with no
 * properties and no map, an object with properties and a map outside a params type (task 480), a
 * list of any other item in a param, and an alias combined with a date-time param (all UNCONFIRMED).
 */
export class PythonAnnotationService {
  /**
   * @param pythonLayoutService - names the module a declared model is imported from.
   * @param pythonNamingService - names inline objects and params twins.
   */
  constructor(
    private readonly pythonLayoutService: PythonLayoutService,
    private readonly pythonNamingService: PythonNamingService,
  ) {}

  /**
   * Writes a type's annotation.
   *
   * @param type - the type.
   * @param scope - the side, the declared models and the subject named on a refusal.
   * @returns the annotation and its imports.
   * @throws UnwritableSdkModelException for a shape the writer does not write yet.
   */
  toAnnotation(type: TypeReference, scope: IPythonTypeScope): IPythonAnnotation {
    const annotation = this.toNonNullAnnotation(type, scope);
    return type.isNullable
      ? this.wrap('Optional', pythonImports.optional, [annotation])
      : annotation;
  }

  /**
   * Lists what a type declares in its module: every inline object with a nested name, as a class,
   * and every union a property holds with an inline object variant, as a `TypeAlias`
   * (`PythonNamingService.toUnionAliasName`), reached through properties, list items, map values and
   * union variants.
   *
   * @param type - the type.
   * @param isChildrenFirst - `true` to list a declaration after those it holds, the order a module
   *   declares them in, model and params alike (`O types/vehicles_for_agency_list_response.py:22-60@b90fe1f`,
   *   `L types/generation_create_params.py:56-110@6360134`, M7 parity round 3); `false` for before,
   *   the order of `__all__` (`L types/generation.py:10-39@6360134`).
   * @returns the objects and unions, in that order.
   */
  listNestedDeclarations(
    type: TypeReference,
    isChildrenFirst: boolean,
  ): Array<IObjectTypeReference | IUnionTypeReference> {
    const childTypes = this.listChildTypes(type);
    const children = childTypes.flatMap((child) =>
      this.listNestedDeclarations(child, isChildrenFirst),
    );
    const isDeclared =
      (type.kind === TypeReferenceKind.object && type.nestedName !== null) ||
      (type.kind === TypeReferenceKind.union &&
        this.pythonNamingService.toUnionAliasName(type) !== null);
    if (!isDeclared) {
      return children;
    }
    return isChildrenFirst ? [...children, type] : [type, ...children];
  }

  /**
   * Writes the value of a union's `TypeAlias`: the union itself, never its alias name.
   *
   * @param type - the union.
   * @param scope - the side the alias is written for.
   * @returns the annotation and its imports.
   */
  toUnionValueAnnotation(type: IUnionTypeReference, scope: IPythonTypeScope): IPythonAnnotation {
    return this.toUnionAnnotation(type, scope);
  }

  /**
   * Lists the declared models a type names, through properties, list items, map values and union
   * variants, without following into the models themselves.
   *
   * @param type - the type.
   * @returns the model names, in walk order, possibly repeated.
   */
  listReferencedModelNames(type: TypeReference): string[] {
    const ownName = type.kind === TypeReferenceKind.model ? [type.name] : [];
    return [
      ...ownName,
      ...this.listChildTypes(type).flatMap((child) => this.listReferencedModelNames(child)),
    ];
  }

  /**
   * Says whether a type holds a `date` string, through properties, list items, map values and
   * union variants, without following into declared models: a declared model refuses one on both
   * its sides, as no pinned SDK shows a date in a model or its params twin (task 477).
   *
   * @param type - the type.
   * @returns `true` when a `date` string is reached.
   */
  holdsDate(type: TypeReference): boolean {
    const isDate =
      type.kind === TypeReferenceKind.primitive &&
      type.primitive === PrimitiveKind.string &&
      type.format === dateFormat;
    return isDate || this.listChildTypes(type).some((child) => this.holdsDate(child));
  }

  /** The annotation of a type, without its nullability. */
  private toNonNullAnnotation(type: TypeReference, scope: IPythonTypeScope): IPythonAnnotation {
    switch (type.kind) {
      case TypeReferenceKind.primitive:
        return this.toPrimitiveAnnotation(type, scope);
      case TypeReferenceKind.model:
        return this.toModelAnnotation(type, scope);
      case TypeReferenceKind.array:
        return this.toArrayAnnotation(type, scope);
      case TypeReferenceKind.object:
        return this.toObjectAnnotation(type, scope);
      case TypeReferenceKind.enum:
        return toLiteralAnnotation(type.members.map(({ value }) => value));
      case TypeReferenceKind.constant:
        return this.toConstantAnnotation(type, scope);
      case TypeReferenceKind.union:
        return this.toUnionOrAliasAnnotation(type, scope);
    }
  }

  /** A scalar: its Python type, `datetime` for a date-time, `object` for an unknown value. */
  private toPrimitiveAnnotation(
    type: IPrimitiveTypeReference,
    scope: IPythonTypeScope,
  ): IPythonAnnotation {
    const isString = type.primitive === PrimitiveKind.string;
    if (isString && type.format === dateTimeFormat) {
      return this.toDateTimeAnnotation(scope.side);
    }
    if (isString && type.format === dateFormat) {
      return this.toDateAnnotation(scope);
    }
    if (type.primitive === PrimitiveKind.unknown) {
      return { text: 'object', imports: [] };
    }
    const text = pythonTypeByPrimitive.get(type.primitive);
    return text === undefined ? this.toFileAnnotation(scope) : { text, imports: [] };
  }

  /** A file: `FileTypes` in a param and an argument; in a model, none (a file in a model is refused). */
  private toFileAnnotation(scope: IPythonTypeScope): IPythonAnnotation {
    return scope.side === PythonTypeSide.model
      ? this.refuse(scope, typeRows.fileInModel)
      : { text: 'FileTypes', imports: [pythonImports.fileTypes] };
  }

  /**
   * A date-time: `datetime` in a model; in a param, sent as an ISO 8601 string from a string or a
   * `datetime`; in an argument, the bare union (`O resources/arrival_and_departure.py:105@b90fe1f`).
   */
  private toDateTimeAnnotation(side: PythonTypeSide): IPythonAnnotation {
    const { annotated, union, datetime, propertyInfo } = pythonImports;
    if (side === PythonTypeSide.model) {
      return { text: 'datetime', imports: [datetime] };
    }
    return side === PythonTypeSide.params
      ? { text: dateTimeParamText, imports: [annotated, union, datetime, propertyInfo] }
      : { text: 'Union[str, datetime]', imports: [union, datetime] };
  }

  /**
   * A date: in a param, sent as an ISO 8601 string from a string or a `datetime.date`; in an
   * argument, the bare union (see the class remarks). A date in a model is refused: no pinned SDK
   * shows one.
   */
  private toDateAnnotation(scope: IPythonTypeScope): IPythonAnnotation {
    const { annotated, union, propertyInfo, date, datetimeModule } = pythonImports;
    if (scope.side === PythonTypeSide.model) {
      return this.refuse(scope, typeRows.dateFormat);
    }
    return scope.side === PythonTypeSide.params
      ? { text: dateParamText, imports: [annotated, union, datetimeModule, propertyInfo] }
      : { text: 'Union[str, date]', imports: [union, date] };
  }

  /**
   * A declared model: its class in a model, its params twin in a param, or, in a param, its class
   * when requests use it but it has no twin (`PythonLayoutService.hasParamTwin`, task 481).
   */
  private toModelAnnotation(type: IModelTypeReference, scope: IPythonTypeScope): IPythonAnnotation {
    const definition = scope.modelsByName.get(type.name);
    if (definition === undefined) {
      return this.refuse(
        scope,
        typeRows.excludedModel,
        `model ${type.name}, which is excluded from Python`,
      );
    }
    const isWrittenOnce =
      definition.wireUse !== ModelWireUse.response &&
      !this.pythonLayoutService.hasParamTwin(definition);
    const isModelSide = scope.side === PythonTypeSide.model || isWrittenOnce;
    const text = isModelSide ? type.name : this.pythonNamingService.toParamTypeName(type.name);
    const modulePath = isModelSide
      ? this.pythonLayoutService.toModelModulePath(definition, scope.casing)
      : this.pythonLayoutService.toParamTwinModulePath(definition, scope.casing);
    return { text, imports: [{ module: modulePath.join('.'), name: text, isPackageModule: true }] };
  }

  /** A list: `List[T]` in a model; in a param, by its item (see the class remarks). */
  private toArrayAnnotation(type: IArrayTypeReference, scope: IPythonTypeScope): IPythonAnnotation {
    const item = this.toAnnotation(type.items, scope);
    if (scope.side === PythonTypeSide.model) {
      return this.wrap('List', pythonImports.list, [item]);
    }
    const { items } = type;
    const isFileItem =
      items.kind === TypeReferenceKind.primitive && items.primitive === PrimitiveKind.file;
    if (item.text === 'str' || isFileItem) {
      return this.wrap('SequenceNotStr', pythonImports.sequenceNotStr, [item]);
    }
    if (items.isNullable) {
      return this.refuse(scope, typeRows.nullableListItems);
    }
    const head = findListParamHead(items, scope.modelsByName);
    if (head === null) {
      return this.refuse(scope, typeRows.listItems, `a list param of ${items.kind} items`);
    }
    const headImport = head === 'Iterable' ? pythonImports.iterable : pythonImports.list;
    return this.wrap(head, headImport, [item]);
  }

  /**
   * An object: its nested class, or `Dict[str, T]` for a map. One holding a date is refused on every
   * side, as a declared model's params twin is: no pinned SDK shows a date below a top-level field.
   */
  private toObjectAnnotation(
    type: IObjectTypeReference,
    scope: IPythonTypeScope,
  ): IPythonAnnotation {
    const refusal = this.findObjectRefusal(type);
    if (refusal !== null) {
      return this.refuse(scope, refusal);
    }
    const hasProperties = type.properties.length > 0;
    if (!hasProperties && type.additionalProperties !== null) {
      const value = this.toAnnotation(type.additionalProperties, scope);
      return this.wrap('Dict', pythonImports.dict, [{ text: 'str', imports: [] }, value]);
    }
    if (!hasProperties) {
      return this.refuse(scope, typeRows.emptyObject);
    }
    if (type.additionalProperties !== null && scope.side !== PythonTypeSide.params) {
      return this.refuse(scope, typeRows.mapBesideProperties);
    }
    if (type.nestedName === null) {
      return this.refuse(scope, typeRows.unnamedInlineObject);
    }
    return this.toNestedClassAnnotation(
      this.pythonNamingService.toNestedTypeName(type.nestedName),
      scope,
    );
  }

  /**
   * Says why an object is refused before its shape is read: an inline composition, or a date it
   * holds (see `toObjectAnnotation`).
   *
   * @param type - the object.
   * @returns the reason, or `null` when neither applies.
   */
  private findObjectRefusal(type: IObjectTypeReference): IUnwritableShapeRow | null {
    if (type.composedModels.length > 0 || type.unmergedTypes.length > 0) {
      return typeRows.inlineComposition;
    }
    return this.holdsDate(type) ? typeRows.dateFormat : null;
  }

  /**
   * An inline object's class: its name where the class is declared in the module, else the name
   * through its params module, which is imported (see the class remarks).
   */
  private toNestedClassAnnotation(className: string, scope: IPythonTypeScope): IPythonAnnotation {
    const { nestedClassModule } = scope;
    if (nestedClassModule === null) {
      return { text: className, imports: [] };
    }
    const moduleSegments = nestedClassModule.split('.');
    const moduleName = moduleSegments.pop() ?? '';
    return {
      text: `${moduleName}.${className}`,
      imports: [{ module: moduleSegments.join('.'), name: moduleName, isPackageModule: true }],
    };
  }

  /** A constant: `Literal[value]`; an auto-filled `x-stainless-const` is refused (UNCONFIRMED). */
  private toConstantAnnotation(
    type: IConstantTypeReference,
    scope: IPythonTypeScope,
  ): IPythonAnnotation {
    return type.isAutoFilled
      ? this.refuse(scope, typeRows.constValue)
      : toLiteralAnnotation([type.value]);
  }

  /** A union: its `TypeAlias` when it has one (`PythonNamingService.toUnionAliasName`), else written out. */
  private toUnionOrAliasAnnotation(
    type: IUnionTypeReference,
    scope: IPythonTypeScope,
  ): IPythonAnnotation {
    const aliasName = this.pythonNamingService.toUnionAliasName(type);
    return aliasName === null
      ? this.toUnionAnnotation(type, scope)
      : this.toNestedClassAnnotation(aliasName, scope);
  }

  /**
   * A union: `Union[...]`, annotated with its discriminator in a model. One holding a date is refused
   * on every side, as an object holding one is (`toObjectAnnotation`; task 477 review round 2, U1).
   */
  private toUnionAnnotation(type: IUnionTypeReference, scope: IPythonTypeScope): IPythonAnnotation {
    if (this.holdsDate(type)) {
      return this.refuse(scope, typeRows.dateFormat);
    }
    const variants = type.variants
      .filter(({ excludedTargets }) => !excludedTargets.includes(pythonTarget))
      .map((variant) => this.toAnnotation(variant.type, scope));
    // One member is written bare, as A writes it (`A types/tool_param.py:49@40155da`): `Union[X]` is no union to pyright.
    const [onlyVariant] = variants;
    if (variants.length === 1 && onlyVariant !== undefined) {
      return onlyVariant;
    }
    const union = this.wrap('Union', pythonImports.union, variants);
    if (type.discriminatorProperty === null || scope.side !== PythonTypeSide.model) {
      return union;
    }
    const { annotated, propertyInfo } = pythonImports;
    return {
      text: `Annotated[${union.text}, PropertyInfo(discriminator=${JSON.stringify(type.discriminatorProperty)})]`,
      imports: [annotated, propertyInfo, ...union.imports],
    };
  }

  /** The types a type holds directly: properties, map values, items and variants. */
  private listChildTypes(type: TypeReference): TypeReference[] {
    if (type.kind === TypeReferenceKind.object) {
      return [
        ...type.properties
          .filter(({ excludedTargets }) => !excludedTargets.includes(pythonTarget))
          .map((property) => property.type),
        ...(type.additionalProperties === null ? [] : [type.additionalProperties]),
      ];
    }
    if (type.kind === TypeReferenceKind.array) {
      return [type.items];
    }
    return type.kind === TypeReferenceKind.union
      ? type.variants
          .filter(({ excludedTargets }) => !excludedTargets.includes(pythonTarget))
          .map((variant) => variant.type)
      : [];
  }

  /** `<head>[<arguments>]`, with the head's import and the arguments'. */
  private wrap(
    head: string,
    headImport: IPythonImport,
    annotations: readonly IPythonAnnotation[],
  ): IPythonAnnotation {
    return {
      text: `${head}[${annotations.map(({ text }) => text).join(', ')}]`,
      imports: [headImport, ...annotations.flatMap(({ imports }) => imports)],
    };
  }

  /**
   * Refuses a shape the writer does not write yet, through its refusal registry row.
   *
   * @param scope - where the shape is written: its subject names the refused shape.
   * @param row - the row.
   * @param reason - the specific reason, when it names more than the row's.
   * @throws UnwritableSdkModelException always.
   */
  private refuse(
    scope: IPythonTypeScope,
    row: IUnwritableShapeRow,
    reason: string = row.reason,
  ): never {
    throw new UnwritableSdkModelException(pythonTarget, scope.subject, reason, row);
  }
}
