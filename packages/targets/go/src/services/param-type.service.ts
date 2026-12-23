import {
  type IMethodModel,
  type IModelDefinition,
  type IParameterModel,
  ParameterLocation,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import type { IShapeRefusal } from '@stainlex/writer-kit';

import {
  goMethodRefusalRows,
  toParameterRefusal,
} from '../constants/go-method-refusal-rows.constant.js';
import { goTarget } from '../constants/go-target.constant.js';
import { isStreamSwitch, listRequestProperties } from '../constants/go-written-scope.constant.js';
import {
  describePathFieldScope,
  isFieldOfScope,
  isWrittenListEncoding,
  isWrittenMapEncoding,
  isWrittenPathFieldScope,
  toMethodScope,
  toParamFormScope,
} from '../constants/go-params-scope.constant.js';
import { toFileFieldType } from '../constants/go-params-struct.constant.js';
import { toGoUnknownType, toV2ScalarFieldType } from '../constants/go-unknown-type.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoParamsScope } from '../interfaces/i-go-params-scope.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoTypeService } from './go-type.service.js';
import { ParamInlineObjectService } from './param-inline-object.service.js';
import { ParamHeaderService } from './param-header.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/**
 * The v2 params field type rule (task 449), one rule for the writer and the shape finder, so a
 * params field is written or refused, never dropped.
 *
 * @remarks
 * - **A primitive** without a `format` is the bare type when required and not nullable, else
 *   `param.Opt[T]` (H:volume.go:153-157@8dd4897). Nullable is `param.Opt[T]` too, which
 *   `param.Null[T]()` sets to null: A's `Metadata.user_id` is `anyOf [string, null]`
 *   (anthropic-04225437-openapi.yml:11763-11766) and A writes `UserID param.Opt[string]`
 *   (A:message.go:4021@80df704); a required nullable one stays `param.Opt[T]`
 *   (`DocumentTitle`, required and `anyOf [string, null]`, anthropic-04225437-openapi.yml:12058-12069;
 *   A:betamessage.go:606@80df704).
 * - **A declared object model** is its params form, `<Model>Param`, when that is written; **a
 *   declared enum** is its own type (`Kind SnapshotKind`, H:instancesnapshot.go:70@8dd4897); **an
 *   inline enum** is `<Owner><Field>` (`IGoParamsScope.inlineEnumOwner`).
 * - **A string constant** is `constant.<Name>` (A:message.go:6613-6614@80df704), only when
 *   required; a described one keeps its description (A:message.go:6504-6509@80df704).
 * - **A list** of primitives or of params forms is `[]T` (H:instance.go:1439, 1472@8dd4897); of an
 *   inline string enum `[]string`, documented with its values (`AllowedCallers`,
 *   A:message.go:1039-1040@80df704). A list of a declared closed enum is refused, in a JSON body
 *   and in a header: no pin in A@80df704 or H@8dd4897 shows one (the census found 0 of 116 closed
 *   enums as list elements). A list of a declared open enum, an alias of `string` (task 450-E),
 *   is `[]<OpenEnum>` in a header, A's `Betas []AnthropicBeta` (A:betafile.go:217@80df704), and is
 *   refused in a JSON body: A lists one only as a header.
 * - **A header** is `ParamHeaderService`'s rule (task 450-E): an optional list of a declared open
 *   enum. **A field of an open enum** is its alias, `Model Model \`json:"model,omitzero"
 *   api:"required"\`` (A:message.go:9171@80df704), when it is required and not nullable in a JSON
 *   body; an optional or nullable one, and one in the query string or a multipart body, has no
 *   pin and is refused.
 * - **The query string** takes primitives, enums and maps (`Tags map[string]string
 *   \`query:"tags,omitzero" json:"-"\``, H:build.go:299@8dd4897; H:instance.go:1746-1756, 1811,
 *   1830@8dd4897; A:model.go:298-305@80df704): no H or A query field is a list or a struct.
 * - **A map** is `GoTypeService.toMapType`'s, in a JSON body or the query string (H:device.go:195,
 *   build.go:299@8dd4897); a map of unknown values, `map[string]any` (A:betamessage.go:4003@80df704),
 *   only in a JSON body (`isWrittenMapEncoding`).
 * - **An unknown value** is a bare `any` in a JSON body, required or not (M18 task 1421,
 *   `toV2ScalarFieldType`), and a list of them `[]any` there (`toListType`), UNCONFIRMED.
 * - **A multipart body** takes primitives and a required file, `io.Reader` (H:build.go:247-273@8dd4897).
 *   An optional single file, an enum and a struct in one are unpinned, and a list of files
 *   (A:betaskill.go:298@80df704) is not written yet, so all are refused.
 * - An optional nullable primitive in the query string or a multipart body is `param.Opt[T]`
 *   (A:betaskill.go:293, 333, 340, betaskillversion.go:348@80df704); a required nullable one there is
 *   written the same way, UNCONFIRMED: A has none.
 * - **An inline object** in a JSON body, plainly, as a list's items or as a map's values, is its
 *   own params struct, and an enum inside one a validated `string` (`ParamInlineObjectService`,
 *   H:instance.go:1444, 1453, 1632@8dd4897; task 639).
 * - Everything else is refused: a nullable model, enum, list or inline object (only a doc comment
 *   names `param.NullStruct`), a list of nullable items, unions (`Of*` request unions), an inline
 *   object outside a method's JSON body, a required enum inside one, maps beyond
 *   `GoTypeService.toMapType`'s, and formats beyond `GoTypeService.toParamsPrimitiveType`'s; a list
 *   of enums in the query string or a multipart body.
 */
export class ParamTypeService {
  /** Names and admits the inline objects of a JSON body, and their enum fields' validators. */
  readonly paramInlineObjectService: ParamInlineObjectService;

  /**
   * @param responseTypeService - finds and classifies declared models, and names fields.
   * @param goTypeService - writes primitives, names enum constants and constant types.
   * @param goNamingService - names an inline list item or map value after its singular.
   * @param paramHeaderService - types header fields and finds the unpinned ones; by default built
   *   from the same two services (since task 639, as `ResponseTypeService` builds its variant
   *   service).
   */
  constructor(
    private readonly responseTypeService: ResponseTypeService,
    private readonly goTypeService: GoTypeService,
    goNamingService: GoNamingService,
    readonly paramHeaderService: ParamHeaderService = new ParamHeaderService(
      responseTypeService,
      goTypeService,
    ),
  ) {
    this.paramInlineObjectService = new ParamInlineObjectService(
      this,
      goTypeService,
      responseTypeService,
      goNamingService,
    );
  }

  /**
   * Writes a params field's Go type.
   *
   * @param field - the field.
   * @param scope - the struct's encoding and inline-enum owner.
   * @param context - the SDK model and its naming.
   * @param seen - the params forms already on the path, so a cycle is refused.
   * @returns the Go type, or `null` when v2 does not write it.
   */
  toParamsFieldType(
    field: IGoParamsField,
    scope: IGoParamsScope,
    context: IGoTypeContext,
    seen: readonly string[] = [],
  ): string | null {
    const { type } = field;
    if (field.location === ParameterLocation.header) {
      return this.paramHeaderService.toHeaderFieldType(field, context);
    }
    if (type.kind === TypeReferenceKind.primitive) {
      return this.toPrimitiveFieldType(field, scope.encoding);
    }
    if (type.isNullable) {
      return null;
    }
    if (type.kind === TypeReferenceKind.constant) {
      return this.toConstantFieldType(field, scope.encoding, context);
    }
    if (type.kind === TypeReferenceKind.enum) {
      return scope.isInlineObject
        ? this.paramInlineObjectService.toValidatedEnumType(field)
        : this.toInlineEnumType(field, scope, context);
    }
    return this.toContainerFieldType(field, scope, context, seen);
  }

  /**
   * Whether a declared object model's params form is written: every property it sends has a type
   * v2 writes in a JSON body.
   *
   * @param definition - a declared object model used in requests.
   * @param context - the SDK model and its naming.
   * @param seen - the models already on the path, so a cycle is refused, never followed forever.
   * @returns whether it is written.
   */
  isWrittenParamForm(
    definition: IModelDefinition,
    context: IGoTypeContext,
    seen: readonly string[] = [],
  ): boolean {
    const scope = toParamFormScope(definition);
    return (
      this.responseTypeService.toModelKind(definition, context) === GoModelKind.object &&
      !seen.includes(definition.name) &&
      listRequestProperties(definition.properties).every(
        (property) =>
          this.toParamsFieldType(
            { ...property, name: property.wireName, location: ParameterLocation.body },
            scope,
            context,
            [...seen, definition.name],
          ) !== null,
      )
    );
  }

  /**
   * Describes each parameter of a method v2 does not write, for the shape finder. A constant the
   * SDK fills in is a params field like any other: written in a JSON body, refused elsewhere. A
   * dual-mode stream's switch is no field (`isStreamSwitch`), and neither is a header the client
   * sends itself (`listHeaderFields`, task 639), so neither is described.
   *
   * @param method - a written method.
   * @param typeName - its params type's name.
   * @param context - the SDK model and its naming.
   * @returns one refusal per parameter, each through its registry row, in the SDK model's order,
   *   then the header parameters no pin shows.
   */
  listUnwrittenMethodParams(
    method: IMethodModel,
    typeName: string,
    context: IGoTypeContext,
  ): IShapeRefusal[] {
    const scope = toMethodScope(method, typeName);
    return [
      ...method.parameters
        .filter(({ excludedTargets }) => !excludedTargets.includes(goTarget))
        .filter((parameter) => !isStreamSwitch(method, parameter))
        .filter(({ isClientManaged }) => !isClientManaged)
        .filter((parameter) => !this.isWrittenMethodParameter(parameter, method, scope, context))
        .map((parameter) => this.describeUnwrittenParam(parameter, method, scope, context)),
      ...this.paramHeaderService
        .listUnpinnedHeaders(method, scope.encoding, context)
        .map((reason) => ({ row: goMethodRefusalRows.headerParameter, reason })),
    ];
  }

  /**
   * Describes a parameter v2 does not write: a list of a declared closed enum, or of an open enum
   * in a JSON body, by its named shape and reason, a query beside a body or a path field v2 does
   * not write by its own, any other by its location and wire name (`toParameterRefusal`).
   */
  private describeUnwrittenParam(
    parameter: IParameterModel,
    method: IMethodModel,
    scope: IGoParamsScope,
    context: IGoTypeContext,
  ): IShapeRefusal {
    const { location, wireName, type, isPositional } = parameter;
    const listReason = this.paramHeaderService.describeEnumList(location, type, context);
    const userDetail = wireName;
    if (listReason !== null) {
      const reason = `${location} parameter ${wireName}, ${listReason}`;
      return { row: goMethodRefusalRows.enumListParameter, reason, userDetail };
    }
    if (
      location === ParameterLocation.path &&
      !isPositional &&
      !isWrittenPathFieldScope(method, scope)
    ) {
      const reason = `path parameter ${wireName}, not positional, ${describePathFieldScope(method, scope)} (no pin shows one)`;
      return { row: goMethodRefusalRows.pathField, reason, userDetail };
    }
    return location === ParameterLocation.query && scope.encoding !== GoParamsEncoding.query
      ? {
          row: goMethodRefusalRows.queryBesideBody,
          reason: `query parameter ${wireName} beside a body (no pin shows one)`,
          userDetail,
        }
      : toParameterRefusal(parameter);
  }

  /**
   * Whether v2 writes a method parameter: a positional path argument
   * (`GoTypeService.toPathArgumentType`), a `string` path field
   * in a scope that takes one (`isWrittenPathFieldScope`), or a params field of the struct's
   * encoding whose type it writes. A soft-required or default-sending (`x-stainless-useDefault`)
   * parameter is refused: no pin shows one. A client-managed header is no parameter of the method
   * at all (`listUnwrittenMethodParams` leaves it out, task 639).
   */
  private isWrittenMethodParameter(
    parameter: IParameterModel,
    method: IMethodModel,
    scope: IGoParamsScope,
    context: IGoTypeContext,
  ): boolean {
    if (parameter.isSoftRequired || parameter.isDefaultSent) {
      return false;
    }
    if (parameter.location === ParameterLocation.path) {
      return parameter.isPositional
        ? this.goTypeService.toPathArgumentType(parameter.type, GoSurface.v2) !== null
        : isWrittenPathFieldScope(method, scope) &&
            this.toParamsFieldType(parameter, scope, context) === 'string';
    }
    return (
      isFieldOfScope(parameter, method, scope) &&
      this.toParamsFieldType(parameter, scope, context) !== null
    );
  }

  /** An inline object's struct, plainly, as a list's items or as a map's values (`ParamInlineObjectService`). */
  private toInlineObjectFieldType(
    field: IGoParamsField,
    scope: IGoParamsScope,
    context: IGoTypeContext,
  ): string | null {
    const inlineObject = this.paramInlineObjectService.findInlineObject(field, scope, context);
    return inlineObject === null ? null : `${inlineObject.typePrefix}${inlineObject.name}`;
  }

  /**
   * A declared model, a map in a JSON body or the query string, a JSON list, or else an inline
   * object's struct, plainly, as a list's items or as a map's values.
   */
  private toContainerFieldType(
    field: IGoParamsField,
    scope: IGoParamsScope,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    const { type } = field;
    if (type.kind === TypeReferenceKind.model) {
      return this.goTypeService.isOpenEnumField(type, field.isRequired, scope.encoding, context)
        ? this.goTypeService.qualifyModelName(type.name, type.name, context)
        : this.toModelFieldType(type.name, scope.encoding, context, seen);
    }
    return (
      this.toMapOrListType(type, scope.encoding, context, seen) ??
      this.toInlineObjectFieldType(field, scope, context)
    );
  }

  /** A map in a JSON body or the query string, or a list (`isWrittenListEncoding`, `toListType`). */
  private toMapOrListType(
    type: TypeReference,
    encoding: GoParamsEncoding,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    if (type.kind === TypeReferenceKind.object) {
      const isMapEncoding = isWrittenMapEncoding(this.goTypeService.findMapValues(type), encoding);
      return isMapEncoding ? this.goTypeService.toMapType(type, GoSurface.v2) : null;
    }
    return type.kind === TypeReferenceKind.array && isWrittenListEncoding(type.items, encoding)
      ? this.toListType(type.items, context, seen)
      : null;
  }

  /** A primitive: bare, `param.Opt[T]` or a bare unknown value (`toV2ScalarFieldType`), or a multipart file. */
  private toPrimitiveFieldType(field: IGoParamsField, encoding: GoParamsEncoding): string | null {
    const { type, isRequired } = field;
    if (type.kind !== TypeReferenceKind.primitive) {
      return null;
    }
    if (type.primitive === PrimitiveKind.file) {
      return toFileFieldType(field, encoding);
    }
    const primitiveType = this.goTypeService.toParamsPrimitiveType(type, isRequired, encoding);
    return primitiveType === null ? null : toV2ScalarFieldType(primitiveType, field, encoding);
  }

  /** A required string constant in a JSON body. */
  private toConstantFieldType(
    field: IGoParamsField,
    encoding: GoParamsEncoding,
    context: IGoTypeContext,
  ): string | null {
    const typeName = this.goTypeService.toConstantTypeName(field.type, context.namingContext);
    const isWritten = typeName !== null && field.isRequired && encoding === GoParamsEncoding.json;
    return isWritten ? `constant.${typeName}` : null;
  }

  /** An inline string enum, outside a multipart body, named for the scope's owner. */
  private toInlineEnumType(
    field: IGoParamsField,
    scope: IGoParamsScope,
    context: IGoTypeContext,
  ): string | null {
    const { type } = field;
    if (
      type.kind !== TypeReferenceKind.enum ||
      scope.inlineEnumOwner === null ||
      scope.encoding === GoParamsEncoding.multipart
    ) {
      return null;
    }
    const typeName = `${scope.inlineEnumOwner}${this.responseTypeService.toFieldName(field.name, context)}`;
    return this.goTypeService.toEnumConstantNames(type, typeName, context) === null
      ? null
      : typeName;
  }

  /** A declared model: an object's params form in a JSON body, or an enum outside multipart. */
  private toModelFieldType(
    name: string,
    encoding: GoParamsEncoding,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    const definition = this.responseTypeService.findModel(name, context);
    const kind =
      definition === undefined ? null : this.responseTypeService.toModelKind(definition, context);
    const qualify = (goName: string): string =>
      this.goTypeService.qualifyModelName(goName, name, context);
    if (kind === GoModelKind.enum) {
      return encoding === GoParamsEncoding.multipart ? null : qualify(name);
    }
    const isWrittenForm =
      kind === GoModelKind.object &&
      definition !== undefined &&
      encoding === GoParamsEncoding.json &&
      this.isWrittenParamForm(definition, context, seen);
    return isWrittenForm ? qualify(this.goTypeService.toParamFormName(name)) : null;
  }

  /**
   * A JSON list of non-nullable primitives, unknown values (`[]any`, UNCONFIRMED: the pinned `any`
   * field in the pinned list rule, ruling R37), inline string enums or declared object models'
   * params forms.
   */
  private toListType(
    items: TypeReference,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    if (items.isNullable) {
      return null;
    }
    if (items.kind === TypeReferenceKind.enum) {
      return items.primitive === PrimitiveKind.string ? '[]string' : null;
    }
    if (items.kind === TypeReferenceKind.model) {
      return this.toModelListType(items.name, context, seen);
    }
    const itemType =
      toGoUnknownType(items, GoSurface.v2) ?? this.goTypeService.toPrimitiveType(items);
    return itemType === null ? null : `[]${itemType}`;
  }

  /** A JSON list of a declared object model's params form; a list of a declared enum is refused. */
  private toModelListType(
    name: string,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    const definition = this.responseTypeService.findModel(name, context);
    const isWrittenForm =
      definition !== undefined && this.isWrittenParamForm(definition, context, seen);
    return isWrittenForm
      ? `[]${this.goTypeService.qualifyModelName(this.goTypeService.toParamFormName(name), name, context)}`
      : null;
  }
}
