import { PrimitiveKind, type TypeReference, TypeReferenceKind } from '@stainlex/sdk-model';

import { toFormMapType } from '../constants/go-params-struct.constant.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoTypeService } from './go-type.service.js';
import type { ParamTypeService } from './param-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/**
 * Writes the v2 JSON lists and maps whose items or values are not inline objects, for
 * `ParamTypeService` (moved out of it in M18 task 1425, its list rule unchanged).
 *
 * @remarks
 * - **A list** of non-nullable primitives is `[]T` (H:instance.go:1439@8dd4897), of an inline
 *   string enum `[]string` (`AllowedCallers`, A:message.go:1039-1040@80df704), and of a declared
 *   object model its params form, `[]<Model>Param` (H:instance.go:1472@8dd4897). A list of a declared
 *   enum is refused.
 * - **A map of a declared object model** is `map[string]<Model>Param` (`toFormMapType`,
 *   `Configs map[string]BetaMCPToolConfigParam`, A:betamessage.go:4164@80df704; M18 task 1425).
 */
export class ParamCollectionTypeService {
  /**
   * @param paramTypeService - says whether a model's params form is written.
   * @param goTypeService - writes primitives, finds a map's values and names params forms.
   * @param responseTypeService - finds declared models.
   */
  constructor(
    private readonly paramTypeService: ParamTypeService,
    private readonly goTypeService: GoTypeService,
    private readonly responseTypeService: ResponseTypeService,
  ) {}

  /**
   * Writes a JSON list of non-nullable primitives, inline string enums or declared object models'
   * params forms.
   *
   * @param items - the list's item type.
   * @param context - the SDK model and its naming.
   * @param seen - the params forms already on the path, so a cycle is refused.
   * @returns the Go type, or `null` when v2 does not write it.
   */
  toListType(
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
      const formName = this.toFormName(items.name, context, seen);
      return formName === null ? null : `[]${formName}`;
    }
    const itemType = this.goTypeService.toPrimitiveType(items);
    return itemType === null ? null : `[]${itemType}`;
  }

  /**
   * Writes a JSON map of a declared object model's params form (`toFormMapType`).
   *
   * @param type - the field's type.
   * @param context - the SDK model and its naming.
   * @param seen - the params forms already on the path, so a cycle is refused.
   * @returns the Go type, or `null` when the type is no such map.
   */
  toModelMapType(
    type: TypeReference,
    context: IGoTypeContext,
    seen: readonly string[],
  ): string | null {
    return toFormMapType(this.goTypeService.findMapValues(type), (name) =>
      this.toFormName(name, context, seen),
    );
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
      ? this.goTypeService.qualifyModelName(this.goTypeService.toParamFormName(name), name, context)
      : null;
  }
}
