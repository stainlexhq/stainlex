import { PrimitiveKind, type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';

import {
  isWrittenListEncoding,
  isWrittenMapEncoding,
} from '../constants/go-params-scope.constant.js';
import { isGoUnknownType, toGoUnknownType } from '../constants/go-unknown-type.constant.js';
import { toFormMapType } from '../constants/go-params-struct.constant.js';
import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoTypeService } from './go-type.service.js';
import type { ParamTypeService } from './param-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/** What a list's Go type starts with. */
const listPrefix = '[]';

/**
 * The v2 params type rule for lists and maps (moved out of `ParamTypeService` in M18 tasks 1422 and
 * 1425, to keep it under the line cap), one rule for the writer and the shape finder.
 *
 * @remarks
 * - **A list** of non-nullable primitives, unknown values, maps, inline string enums or declared
 *   object models' params forms is `[]T` (H:instance.go:1439, 1472@8dd4897), in a JSON body, or in the
 *   query string for items that are no model and no unknown value (`isWrittenListEncoding`).
 * - **A map** is `GoTypeService.toMapType`'s, in a JSON body or the query string
 *   (`isWrittenMapEncoding`); a map of a declared object model's params form,
 *   `map[string]<Model>Param`, in a JSON body (`toFormMapType`, M18 task 1425); and a map of an inline
 *   string enum's values there `map[string]string`, as a list of them is `[]string`, UNCONFIRMED.
 * - **A nullable list or map in a JSON body** is the plain slice or map, `omitzero`, which the
 *   caller sets to null with `param.NullSlice` / `param.NullMap`
 *   (H:packages/param/null.go:5-19@0.21.0). No pin pairs a nullable spec list or map with its params
 *   field, so the form is UNCONFIRMED (ruling R37); `ParamTypeService.toParamsFieldType` lets it
 *   through (`isUnwrittenV2Nullable`). Null is sent in a JSON body only, so in the query string a
 *   nullable list or map stays refused (ruling R49).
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
   * @param seen - the params forms already on the path, so a cycle ends.
   * @returns the Go type, or `null` when v2 does not write it as a list or a map.
   */
  toContainerType(
    type: TypeReference,
    encoding: GoParamsEncoding,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    if (type.kind === TypeReferenceKind.object) {
      return isGoUnknownType(type) && encoding === GoParamsEncoding.json
        ? toGoUnknownType(type, GoSurface.v2)
        : this.toMapType(type, encoding, context, seen);
    }
    return type.kind === TypeReferenceKind.array && isWrittenListEncoding(type.items, encoding)
      ? this.toListType(type.items, context, seen)
      : null;
  }

  /**
   * A map of primitives, unknown values or maps (`GoTypeService.toMapType`), or, in a JSON body, of an
   * inline string enum's values or a declared model's params form.
   */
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
    const mapType = this.goTypeService.toMapType(type, GoSurface.v2);
    if (mapType !== null || encoding !== GoParamsEncoding.json) {
      return mapType;
    }
    if (values?.kind === TypeReferenceKind.enum) {
      return values.primitive === PrimitiveKind.string && !values.isNullable
        ? 'map[string]string'
        : null;
    }
    return toFormMapType(values, (name) => this.toFormName(name, context, seen));
  }

  /**
   * A JSON list of non-nullable primitives, unknown values (`[]any`, UNCONFIRMED: the pinned `any`
   * field in the pinned list rule, ruling R37), maps (`[]map[string]any`, UNCONFIRMED likewise), inline string enums or declared object models'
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
      const formName = this.toFormName(items.name, context, seen);
      return formName === null ? null : `${listPrefix}${formName}`;
    }
    const itemType = this.goTypeService.toListItemType(items);
    return itemType === null ? null : `${listPrefix}${itemType}`;
  }

  /** A declared object model's written params form, qualified; `null` for a declared enum or an unwritten form. */
  private toFormName(
    name: string,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    const definition = this.responseTypeService.findModel(name, context);
    const isWrittenForm =
      definition !== undefined &&
      this.paramTypeService.isWrittenParamForm(definition, context, seen);
    return isWrittenForm
      ? this.goTypeService.qualifyModelName(
          this.goTypeService.toParamFormName(name, context),
          name,
          context,
        )
      : null;
  }
}
