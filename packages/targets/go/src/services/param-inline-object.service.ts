import {
  ParameterLocation,
  PrimitiveKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { listRequestProperties } from '../constants/go-written-scope.constant.js';
import { toGoStringLiteral } from '../constants/go-string-literal.constant.js';
import { GoParamsEncoding } from '../enums/go-params-encoding.enum.js';
import type { IGoParamsField } from '../interfaces/i-go-params-field.js';
import type { IGoInlineObject } from '../interfaces/i-go-inline-object.js';
import type { IGoParamsScope } from '../interfaces/i-go-params-scope.js';
import type { IGoParamsStruct } from '../interfaces/i-go-params-struct.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoTypeService } from './go-type.service.js';
import type { ParamTypeService } from './param-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/**
 * Says which inline objects of a v2 JSON body v2 writes as params structs of their own, names them,
 * and writes the enum fields inside them (tasks 636 part B and 639): one rule for the params type
 * rule, the params struct writer and the name-clash check.
 *
 * @remarks
 * - **An inline object** is the struct `<Params><Field>` (`GPU InstanceNewParamsGPU`,
 *   H:instance.go:1453, 1556@8dd4897), nested ones named one level down
 *   (`InstanceNewParamsNetworkEgress`, :1608).
 * - **A list of inline objects** is `[]<Owner><Singular>` (`Requests []MessageBatchNewParamsRequest`,
 *   A:messagebatch.go:493, 506@80df704; `Inject []InstanceNewParamsCredentialInject`,
 *   H:instance.go:1487@8dd4897), and **a map of inline objects** `map[string]<Owner><Singular>`
 *   (`Credentials map[string]InstanceNewParamsCredential`, H:instance.go:1444, 1486@8dd4897, H's one
 *   map of objects). The item's own inline types are named under the singular
 *   (`MessageBatchNewParamsRequestParams`, A:messagebatch.go:534@80df704;
 *   `InstanceNewParamsCredentialInjectAs`, `InstanceNewParamsCredentialSource`,
 *   H:instance.go:1504-1548@8dd4897), unlike v1's response list items, which use the plural.
 * - **An enum inside an inline object** is a plain `string`, documented with its values, whose
 *   values are registered in an `init()` after the struct's methods, one
 *   `apijson.RegisterFieldValidator` per field in property order (`Mode string`,
 *   H:instance.go:1632, 1644-1648@8dd4897; `ServiceTier string`, A:messagebatch.go:678, 801-805;
 *   two fields, `service_tier` then `speed`, A:betamessagebatch.go:844-851@80df704). Both pins
 *   are optional string enums; a required one has no pin and is refused.
 * - **In a declared model's params form** the struct is `<Model><Field>Param` (`ToolInputSchemaParam`,
 *   A:message.go@80df704), a list's item or a map's value by the same rule, UNCONFIRMED.
 * - A nullable inline object, one outside a JSON body, and a map or list of nullable ones are
 *   refused.
 */
export class ParamInlineObjectService {
  /**
   * @param paramTypeService - writes each field's type, which may be an inline object again.
   * @param goTypeService - recognises a plain inline object and a map.
   * @param responseTypeService - names fields.
   * @param goNamingService - names a list's item or a map's value after its singular.
   */
  constructor(
    private readonly paramTypeService: ParamTypeService,
    private readonly goTypeService: GoTypeService,
    private readonly responseTypeService: ResponseTypeService,
    private readonly goNamingService: GoNamingService,
  ) {}

  /**
   * Finds the inline object a JSON params field holds, when v2 writes its struct: every request
   * property of it has a type v2 writes in the struct's own scope.
   *
   * @param field - the field.
   * @param scope - its struct's scope.
   * @param context - the SDK model and its naming.
   * @param seen - the params forms already on the path, so a model that holds itself here ends.
   * @returns the inline object, or `null` when the field holds none or v2 does not write it.
   */
  findInlineObject(
    field: IGoParamsField,
    scope: IGoParamsScope,
    context: IGoTypeContext,
    seen: readonly string[] = [],
  ): IGoInlineObject | null {
    const isDeclared = scope.encoding === GoParamsEncoding.json && scope.inlineEnumOwner !== null;
    const held = isDeclared ? this.findHeldObject(field.type) : null;
    if (held === null) {
      return null;
    }
    const fieldName =
      held.typePrefix === ''
        ? this.responseTypeService.toFieldName(field.name, context)
        : this.goNamingService.toListItemName(field.name, context.namingContext);
    const ownerName = `${scope.inlineEnumOwner ?? ''}${fieldName}`;
    const name = `${ownerName}${scope.inlineObjectSuffix}`;
    const nestedScope = { ...scope, inlineEnumOwner: ownerName, isInlineObject: true };
    const isWritten = listRequestProperties(held.type.properties).every(
      (property) =>
        this.paramTypeService.toParamsFieldType(
          { ...property, name: property.wireName, location: ParameterLocation.body },
          nestedScope,
          context,
          seen,
        ) !== null,
    );
    return isWritten ? { ...held, name, ownerName } : null;
  }

  /**
   * Writes an enum field inside an inline object: `string`, for an optional string enum.
   *
   * @param field - an enum field.
   * @returns `string`, or `null` when v2 does not write it.
   */
  toValidatedEnumType(field: IGoParamsField): string | null {
    const isWritten =
      field.type.kind === TypeReferenceKind.enum &&
      field.type.primitive === PrimitiveKind.string &&
      !field.isRequired;
    return isWritten ? 'string' : null;
  }

  /**
   * Writes the `init()` that registers the values of a params struct's validated enum fields, in
   * property order; none when it has none.
   *
   * @param struct - a params struct.
   * @returns the lines.
   */
  toFieldValidatorLines(struct: IGoParamsStruct): string[] {
    const validatedFields = struct.isInlineObject
      ? struct.fields.filter(({ type }) => type.kind === TypeReferenceKind.enum)
      : [];
    if (validatedFields.length === 0) {
      return [];
    }
    return [
      'func init() {',
      ...validatedFields.flatMap(({ wireName, type }) => {
        const values = type.kind === TypeReferenceKind.enum ? type.members : [];
        const cells = [wireName, ...values.map(({ value }) => String(value))];
        return [
          `\tapijson.RegisterFieldValidator[${struct.typeName}](`,
          `\t\t${cells.map((cell) => toGoStringLiteral(cell)).join(', ')},`,
          '\t)',
        ];
      }),
      '}',
    ];
  }

  /** The plain inline object a type holds itself, as a list's items or as a map's values. */
  private findHeldObject(type: TypeReference): Omit<IGoInlineObject, 'name' | 'ownerName'> | null {
    if (this.goTypeService.isPlainInlineObject(type)) {
      return { type, typePrefix: '' };
    }
    if (type.kind === TypeReferenceKind.array) {
      return this.toHeldObject(type.items, '[]');
    }
    const values = this.goTypeService.findMapValues(type);
    return values === null ? null : this.toHeldObject(values, 'map[string]');
  }

  /** A list's items or a map's values, when they are a plain inline object. */
  private toHeldObject(
    type: TypeReference,
    typePrefix: string,
  ): Omit<IGoInlineObject, 'name' | 'ownerName'> | null {
    return this.goTypeService.isPlainInlineObject(type) ? { type, typePrefix } : null;
  }
}
