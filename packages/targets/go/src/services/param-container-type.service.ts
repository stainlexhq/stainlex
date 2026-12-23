import { PrimitiveKind, type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';

import {
  isWrittenListEncoding,
  isWrittenMapEncoding,
} from '../constants/go-params-scope.constant.js';
import { toGoUnknownType } from '../constants/go-unknown-type.constant.js';
import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoTypeService } from './go-type.service.js';
import type { ParamTypeService } from './param-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/** What a list's Go type starts with. */
const listPrefix = '[]';

/** What a map's Go type starts with. */
const mapPrefix = 'map[string]';

/**
 * The v2 params type rule for lists and maps (moved out of `ParamTypeService` in M18 task 1422, to
 * keep it under the line cap), one rule for the writer and the shape finder.
 *
 * @remarks
 * - **A list** of non-nullable primitives, unknown values, inline string enums or declared object
 *   models' params forms is `[]T` (H:instance.go:1439, 1472@8dd4897), in a JSON body, or in the
 *   query string for items that are no model and no unknown value (`isWrittenListEncoding`).
 * - **A map** is `GoTypeService.toMapType`'s, in a JSON body or the query string
 *   (`isWrittenMapEncoding`); a map of a declared object model's params form,
 *   `map[string]<Model>Param`, in a JSON body (`Configs map[string]BetaMCPToolConfigParam
 *   \`json:"configs,omitzero"\``, A:betamessage.go:4164@80df704; M18 task 1422).
 * - **A nullable list or map** is the plain slice or map, `omitzero`, which the caller sets to
 *   null with `param.NullSlice` / `param.NullMap` (H:packages/param/null.go:5-19@0.21.0). No pin
 *   pairs a nullable spec list or map with its params field, so the form is UNCONFIRMED (ruling
 *   R37); `ParamTypeService.toParamsFieldType` lets it through (`isUnwrittenV2Nullable`).
 */
export class ParamContainerTypeService {
  /**
   * @param paramTypeService - says whether a declared model's params form is written.
   * @param goTypeService - writes primitives and maps, and qualifies model names.
   * @param responseTypeService - finds declared models.
   */
  constructor(
    private readonly paramTypeService: ParamTypeService,
    private readonly goTypeService: GoTypeService,
    private readonly responseTypeService: ResponseTypeService,
  ) {}

  /**
   * Writes a list or map params field's Go type.
   *
   * @param type - the field's type.
   * @param encoding - its struct's encoding.
   * @param context - the SDK model and its naming.
   * @param seen - the params forms already on the path, so a cycle is refused.
   * @returns the Go type, or `null` when v2 does not write it as a list or a map.
   */
  toContainerType(
    type: TypeReference,
    encoding: GoParamsEncoding,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    if (type.kind === TypeReferenceKind.object) {
      return this.toMapType(type, encoding, context, seen);
    }
    return type.kind === TypeReferenceKind.array && isWrittenListEncoding(type.items, encoding)
      ? this.toListType(type.items, context, seen)
      : null;
  }

  /** A map of primitives or unknown values (`GoTypeService.toMapType`), or of a declared model's params form in a JSON body. */
  private toMapType(
    type: TypeReference,
    encoding: GoParamsEncoding,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    const values = this.goTypeService.findMapValues(type);
    if (!isWrittenMapEncoding(values, encoding)) {
      return null;
    }
    const isModelMap =
      values?.kind === TypeReferenceKind.model && encoding === GoParamsEncoding.json;
    return isModelMap && !values.isNullable
      ? this.toModelFormType(mapPrefix, values.name, context, seen)
      : this.goTypeService.toMapType(type, GoSurface.v2);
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
      return items.primitive === PrimitiveKind.string ? `${listPrefix}string` : null;
    }
    if (items.kind === TypeReferenceKind.model) {
      return this.toModelFormType(listPrefix, items.name, context, seen);
    }
    const itemType =
      toGoUnknownType(items, GoSurface.v2) ?? this.goTypeService.toPrimitiveType(items);
    return itemType === null ? null : `${listPrefix}${itemType}`;
  }

  /**
   * A list or map of a declared object model's params form; of a declared enum it is refused.
   *
   * @param prefix - `[]` or `map[string]`.
   * @param name - the model's type name.
   * @param context - the SDK model and its naming.
   * @param seen - the params forms already on the path.
   * @returns the Go type, or `null` when the model's params form is not written.
   */
  private toModelFormType(
    prefix: string,
    name: string,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    const definition = this.responseTypeService.findModel(name, context);
    const isWrittenForm =
      definition !== undefined &&
      this.paramTypeService.isWrittenParamForm(definition, context, seen);
    const formName = this.goTypeService.toParamFormName(name);
    return isWrittenForm
      ? `${prefix}${this.goTypeService.qualifyModelName(formName, name, context)}`
      : null;
  }
}
