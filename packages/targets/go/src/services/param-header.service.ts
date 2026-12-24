import {
  HttpMethod,
  type IMethodModel,
  type IParameterModel,
  ParameterLocation,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import type { IShapeRefusal } from '@stainlex/writer-kit';

import { toParameterRefusal } from '../constants/go-method-refusal-rows.constant.js';
import { listHeaderFields, listV2BodyFields } from '../constants/go-written-scope.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoTypeService } from './go-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/**
 * The verbs a method holding header fields alone is pinned on: GET takes them as `query`, DELETE and
 * POST as `body` (A:betafile.go:74, 90, betamessagebatch.go:153@80df704).
 */
const headerOnlyVerbs: readonly HttpMethod[] = [HttpMethod.get, HttpMethod.delete, HttpMethod.post];

/** Why a method's second header is refused, on both surfaces (review of M18 task 1331). */
const secondHeaderReason = 'a second header (no pin shows two)';

/** The scalar Go types a header is sent as, through `fmt.Sprintf("%v", …)` (M18 task 1331). */
const headerScalarTypes: readonly string[] = ['string', 'int64', 'float64', 'bool'];

/** Why a list of a declared closed enum is refused, in the diagnostic that names it. */
const closedEnumListReason =
  'no pin in A@80df704 or H@8dd4897; the census found 0 of 116 closed enums as list elements';

/** Why a list of an open enum in a JSON body is refused, in the diagnostic that names it. */
const openEnumBodyListReason =
  'no pin in A@80df704 or H@8dd4897: A lists one only as a header, `Betas []AnthropicBeta`, A:betafile.go:217@80df704';

/**
 * The v2 header field rule (task 450): which header fields a params struct holds, and where no pin
 * shows one, so each is written or refused, never dropped; and why a list of an enum in a header or
 * JSON body is refused.
 *
 * @remarks
 * - Every A header field is `Betas []AnthropicBeta \`header:"anthropic-beta,omitzero" json:"-"\``,
 *   optional (A:betafile.go:217@80df704; census: 26 params structs, one header each, last); H has
 *   none. So a header is written only as an optional list of a declared open enum, `[]<OpenEnum>`:
 *   A's element is an open enum written as an alias (A:beta.go:41@80df704, spec
 *   anthropic-04225437-openapi.yml:15163-15166; task 450-E). A list of a declared closed enum has
 *   no pin (the census found 0 of 116 closed enums as list elements) and is refused.
 * - An optional scalar header is written as `param.Opt[T]` since M18 task 1331, by analogy with
 *   L's v1 header (L:card.go:54-55, 1324@008aeaf), UNCONFIRMED on v2.
 * - Refused, as unpinned: a required, nullable or other header; two headers on one method;
 *   a header beside a body constant (no A struct has both, so their order is unknown); and headers
 *   alone on a verb other than GET, DELETE or POST.
 */
export class ParamHeaderService {
  /**
   * @param responseTypeService - finds and classifies declared models.
   * @param goTypeService - names a declared model as the file being written spells it.
   */
  constructor(
    private readonly responseTypeService: ResponseTypeService,
    private readonly goTypeService: GoTypeService,
  ) {}

  /**
   * Writes a header field's Go type: an optional list of a declared open enum, or an optional
   * unformatted scalar as `param.Opt[T]` (M18 task 1331, UNCONFIRMED: no v2 pin has a scalar
   * header; L's v1 `IdempotencyKey param.Field[string]`, L:card.go:1324@008aeaf, in v2's optional form).
   *
   * @param field - a header field.
   * @param context - the SDK model and its naming.
   * @returns `[]<OpenEnum>` or `param.Opt[T]`, or `null` when v2 does not write it.
   */
  toHeaderFieldType(field: IGoParamsField, context: IGoTypeContext): string | null {
    const { type } = field;
    if (type.kind === TypeReferenceKind.primitive) {
      return this.toScalarHeaderFieldType(field);
    }
    const isOptionalList =
      !field.isRequired && !type.isNullable && type.kind === TypeReferenceKind.array;
    if (!isOptionalList || type.items.kind !== TypeReferenceKind.model || type.items.isNullable) {
      return null;
    }
    const itemKind = this.findModelKind(type.items.name, context);
    const { name } = type.items;
    return itemKind === GoModelKind.openEnum
      ? `[]${this.goTypeService.qualifyModelName(name, name, context)}`
      : null;
  }

  /**
   * Whether v1 writes a header parameter as a params field (M18 task 1331): a scalar sent through
   * `fmt.Sprintf("%v", …)`, as L's `IdempotencyKey param.Field[string]` (L:card.go:54-55,
   * 1324@008aeaf), with no default the SDK sends and not soft-required (no v1 pin shows either). A
   * non-string scalar is written by the same rule, UNCONFIRMED (L's are strings). A header the client
   * sends itself (`isClientManaged`) stays refused on v1, as before task 1331.
   *
   * @remarks
   * L pins one optional header beside a body. As on v2, a required header (whose `.Present` send
   * would not enforce it) and a second header on one method are refused: no pin shows either
   * (review of task 1331). A header beside query fields, in a `params` struct with `URLQuery`, is
   * written by the same rule, UNCONFIRMED.
   *
   * @param method - the header's method.
   * @param parameter - a header parameter the client does not send itself.
   * @returns whether v1 writes it.
   */
  isWrittenV1Header(method: IMethodModel, parameter: IParameterModel): boolean {
    return listHeaderFields(method)[0] === parameter && this.isWrittenV1HeaderAlone(parameter);
  }

  /**
   * Describes a parameter v1 does not write: a header v1 would write were it the method's only one
   * as v2 words it (`listUnpinnedHeaders`), `header parameter <name>, a second header (no pin shows
   * two)`; any other by its location and wire name (`toParameterRefusal`).
   *
   * @param parameter - a parameter v1 does not write.
   * @returns its refusal.
   */
  toV1ParameterRefusal(parameter: IParameterModel): IShapeRefusal {
    const refusal = toParameterRefusal(parameter);
    const isSecondHeader =
      parameter.location === ParameterLocation.header && this.isWrittenV1HeaderAlone(parameter);
    return isSecondHeader
      ? { ...refusal, reason: `${refusal.reason}, ${secondHeaderReason}` }
      : refusal;
  }

  /** Whether v1 writes a header parameter when it is its method's only header. */
  private isWrittenV1HeaderAlone(parameter: IParameterModel): boolean {
    return (
      !parameter.isClientManaged &&
      !parameter.isDefaultSent &&
      !parameter.isSoftRequired &&
      !parameter.isRequired &&
      this.toScalarHeaderType(parameter.type, GoSurface.v1) !== null
    );
  }

  /** A v2 optional scalar header's `param.Opt[T]`, or `null` for a required or unwritten one. */
  private toScalarHeaderFieldType(field: IGoParamsField): string | null {
    const scalar = this.toScalarHeaderType(field.type, GoSurface.v2);
    return field.isRequired || scalar === null ? null : `param.Opt[${scalar}]`;
  }

  /** A non-nullable scalar's Go type on a surface (`GoTypeService.toFormattedType`), if `%v` prints it as sent. */
  private toScalarHeaderType(type: TypeReference, surface: GoSurface): string | null {
    const goType = type.isNullable ? null : this.goTypeService.toFormattedType(type, surface);
    return goType !== null && headerScalarTypes.includes(goType) ? goType : null;
  }

  /**
   * Describes each header field whose type v2 writes but whose place no pin shows: one beside a
   * body constant, a second header, or headers alone on a verb other than GET, DELETE or POST.
   *
   * @param method - a written method.
   * @param encoding - its params struct's encoding.
   * @param context - the SDK model and its naming.
   * @returns one description per such header, in the SDK model's order.
   */
  listUnpinnedHeaders(
    method: IMethodModel,
    encoding: GoParamsEncoding,
    context: IGoTypeContext,
  ): string[] {
    const hasConstant = listV2BodyFields(method).some(
      ({ type }) => type.kind === TypeReferenceKind.constant,
    );
    const isAloneOnOtherVerb =
      encoding === GoParamsEncoding.headers && !headerOnlyVerbs.includes(method.httpMethod);
    return listHeaderFields(method).flatMap((header, index) => {
      const subject = `header parameter ${header.wireName}`;
      if (this.toHeaderFieldType(header, context) === null) {
        return [];
      }
      if (hasConstant) {
        return [`${subject} beside a constant (no pin shows one)`];
      }
      if (index > 0) {
        return [`${subject}, ${secondHeaderReason}`];
      }
      return isAloneOnOtherVerb
        ? [`${subject} alone on a ${method.httpMethod} method (no pin shows one)`]
        : [];
    });
  }

  /**
   * Says why a header or JSON body list of a declared enum is not written: a closed enum's list has
   * no pin, and an open enum's has one only as a header.
   *
   * @param location - the parameter's location.
   * @param type - the parameter's type.
   * @param context - the SDK model and its naming.
   * @returns the named shape and reason, or `null` when the parameter is not such a list.
   */
  describeEnumList(
    location: ParameterLocation,
    type: TypeReference,
    context: IGoTypeContext,
  ): string | null {
    const isHeaderOrBody =
      location === ParameterLocation.header || location === ParameterLocation.body;
    if (
      !isHeaderOrBody ||
      type.kind !== TypeReferenceKind.array ||
      type.items.kind !== TypeReferenceKind.model
    ) {
      return null;
    }
    const itemKind = this.findModelKind(type.items.name, context);
    if (itemKind === GoModelKind.enum) {
      return `a list of a declared closed enum (${closedEnumListReason})`;
    }
    const isOpenEnumInBody =
      itemKind === GoModelKind.openEnum && location === ParameterLocation.body;
    return isOpenEnumInBody
      ? `a list of an open enum in a JSON body (${openEnumBodyListReason})`
      : null;
  }

  /** What v2 writes a declared model's name as, or `null` when it is not declared or not written. */
  private findModelKind(name: string, context: IGoTypeContext): GoModelKind | null {
    const definition = this.responseTypeService.findModel(name, context);
    return definition === undefined
      ? null
      : this.responseTypeService.toModelKind(definition, context);
  }
}
