import {
  type IMethodModel,
  type IModelTypeReference,
  ModelWireUse,
  type IObjectTypeReference,
  type IPropertyModel,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { orderGoFields } from '../constants/go-field-order.constant.js';
import {
  findMethodResponseMap,
  findMethodResponseObject,
} from '../constants/go-method-result.constant.js';
import {
  listResponseProperties,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoV1InlineObject } from '../interfaces/i-go-v1-inline-object.js';
import type { IGoV1MethodResponse } from '../interfaces/i-go-v1-method-response.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoTypeService } from './go-type.service.js';
import type { V1TypeService } from './v1-type.service.js';

/**
 * Says which inline objects of a v1 response v1 writes as structs of their own, and names them
 * (task 636 B3-v1): one rule for the writers, the name-clash check and the shape finder.
 *
 * @remarks
 * - **An inline object** (a schema no model declares, `$ref`'d or inline) is the struct
 *   `<Owner><Property>`: `AgencyGetResponseDataEntry` (O:agency.go:72, 94@f279718). A nullable one
 *   is the same struct, tagged `api:"nullable"` by its field (`LastKnownLocation`,
 *   O:arrivalanddeparture.go:281, 346@f279718).
 * - **A list of inline objects** is `[]<Owner><Singular>`, the item named after the property's
 *   singular (`Situations []ReferencesSituation`, O:shared/shared.go:12@f279718;
 *   `NearbyStopIDs []…NearbyStopID`, O:arrivalsanddeparturesforlocation.go:95@f279718); the item's
 *   own inline types are named under the plural, `ReferencesSituationsActiveWindow`,
 *   `ReferencesSituationsConsequencesConditionDetails` (O:shared/shared.go:116-273@f279718), its inline
 *   enums too (`DocumentRequiredDocumentUploadsStatus`, L:shared/shared.go:175, 244@008aeaf).
 * - Each is written only when every response field is one v1 writes; a union field in one is refused,
 *   as no pin shows one there and its registration would be missed. A nullable list item and an
 *   object composed by `allOf` stay refused.
 * - **A map of inline objects**, nullable or not, is `map[string]<Owner><Singular>`, named as a
 *   list's items: K's nullable map of objects (`Categories map[string]PreferenceSetCategoriesUnion
 *   \`json:"categories,nullable"\``, K:recipientpreference.go:43@4b86a0d) with an inline struct as
 *   its values, UNCONFIRMED (M18 task 1423, ruling R37). Its values may not be nullable.
 */
export class V1InlineObjectService {
  /**
   * @param v1TypeService - writes each field's type, which may be an inline object again.
   * @param goNamingService - names a list's item after its singular.
   * @param goTypeService - recognises a plain inline object.
   */
  constructor(
    private readonly v1TypeService: V1TypeService,
    private readonly goNamingService: GoNamingService,
    private readonly goTypeService: GoTypeService,
  ) {}

  /**
   * Finds the inline object a response property holds, plainly, as a list's items or as a map's
   * values, when v1 writes
   * it.
   *
   * @param type - the property's type.
   * @param ownerName - the name its owner's inline types are named under.
   * @param propertyName - the property's wire name.
   * @param context - the SDK model and its naming.
   * @returns the struct, or `null` when the type holds no inline object v1 writes.
   */
  toInlineObject(
    type: TypeReference,
    ownerName: string,
    propertyName: string,
    context: IGoTypeContext,
  ): IGoV1InlineObject | null {
    const typePrefix = this.toHeldPrefix(type);
    const objectType = typePrefix === '' ? type : this.findHeldItem(type);
    const isItem = typePrefix !== '';
    if (
      objectType === null ||
      !this.isInlineObject(objectType) ||
      (isItem && objectType.isNullable)
    ) {
      return null;
    }
    const childOwnerName = this.v1TypeService.toInlineTypeName(ownerName, propertyName, context);
    const itemName = this.goNamingService.toListItemName(propertyName, context.namingContext);
    return this.areFieldsWritten(objectType.properties, childOwnerName, context)
      ? {
          name: isItem ? `${ownerName}${itemName}` : childOwnerName,
          ownerName: childOwnerName,
          type: objectType,
          typePrefix,
        }
      : null;
  }

  /**
   * Lists the inline objects response properties hold, at every depth, each before its own, in
   * field order (O:shared/shared.go:116-402@f279718).
   *
   * @param properties - a struct's properties.
   * @param ownerName - the name the struct's inline types are named under.
   * @param context - the SDK model and its naming.
   * @returns the structs.
   */
  listInlineObjects(
    properties: readonly IPropertyModel[],
    ownerName: string,
    context: IGoTypeContext,
  ): IGoV1InlineObject[] {
    return orderGoFields(listResponseProperties(properties)).flatMap(({ type, wireName }) => {
      const inlineObject = this.toInlineObject(type, ownerName, wireName, context);
      return inlineObject === null
        ? []
        : [
            inlineObject,
            ...this.listInlineObjects(
              inlineObject.type.properties,
              inlineObject.ownerName,
              context,
            ),
          ];
    });
  }

  /**
   * Finds a v1 method's own response struct, `<Prefix><Method>Response`
   * (`GoNamingService.toMethodResponseTypeName`), for the object `findMethodResponseObject` finds:
   * its own properties as fields, and the one declared object model its `allOf` composes embedded
   * after the `JSON` field (`AgencyGetResponse` embeds `shared.ResponseWrapper`,
   * O:agency.go:49-53@f279718); with nothing composed, a plain struct (`CardProvisionResponse`,
   * L:card.go:944@008aeaf). For the map `findMethodResponseMap` finds, the same name declares the
   * map (`GoTypeService.toMapType`): `type StoreInventoryResponse map[string]int64`
   * (WG:store.go:45, 52@21c4647e; task 1332, U-8).
   *
   * @remarks
   * Refused (`null`): more than one composed model, a composed model that is not a non-nullable
   * object model v1 writes as a response struct, a nullable object, an unmerged part, no own
   * property, or an own field v1 does not write. Only O's composition, one shared model and one
   * inline object, is pinned; a composed model of a resource is the same rule, UNCONFIRMED.
   *
   * @param method - a written method.
   * @param context - the SDK model and its naming.
   * @returns the struct or map, or `null` when the method answers with no such object or v1 does
   *   not write it.
   */
  toMethodResponse(method: IMethodModel, context: IGoTypeContext): IGoV1MethodResponse | null {
    const mapResponse = findMethodResponseMap(method);
    const type = findMethodResponseObject(method) ?? mapResponse;
    const resource = listWrittenResources(context.model.resources).find(({ methods }) =>
      methods.includes(method),
    );
    if (type === null || resource === undefined) {
      return null;
    }
    const name = this.goNamingService.toMethodResponseTypeName(
      resource.resourcePath,
      method.name,
      context.namingContext,
    );
    if (mapResponse !== null) {
      const mapType = this.goTypeService.toMapType(mapResponse, GoSurface.v1);
      return mapType === null ? null : { name, type, mapType, embeddedTypeName: null };
    }
    return this.toStructResponse(type, name, context);
  }

  /** A method's own response struct named `name`, or `null` when v1 does not write the object. */
  private toStructResponse(
    type: IObjectTypeReference,
    name: string,
    context: IGoTypeContext,
  ): IGoV1MethodResponse | null {
    if (!this.isMethodObject(type)) {
      return null;
    }
    const [composed] = type.composedModels;
    const embeddedTypeName = composed === undefined ? null : this.toEmbeddedName(composed, context);
    const isWritten =
      (composed === undefined || embeddedTypeName !== null) &&
      this.areFieldsWritten(type.properties, name, context);
    return isWritten ? { name, type, mapType: null, embeddedTypeName } : null;
  }

  /** Whether v1 writes every response field of a struct: no union, and a type v1 writes. */
  private areFieldsWritten(
    properties: readonly IPropertyModel[],
    ownerName: string,
    context: IGoTypeContext,
  ): boolean {
    return listResponseProperties(properties).every(
      ({ type, wireName }) =>
        type.kind !== TypeReferenceKind.union &&
        this.v1TypeService.toResponseType(type, ownerName, wireName, context) !== null,
    );
  }

  /**
   * Lists the type names a v1 method's own response struct declares, for the name-clash check: the
   * struct's, then its inline objects', depth first.
   *
   * @param method - a written method.
   * @param context - the SDK model and its naming.
   * @returns the names, none when the method has no such struct.
   */
  listMethodResponseTypeNames(method: IMethodModel, context: IGoTypeContext): string[] {
    const response = this.toMethodResponse(method, context);
    return response === null
      ? []
      : [
          response.name,
          ...this.listInlineObjects(response.type.properties, response.name, context).map(
            ({ name }) => name,
          ),
        ];
  }

  /** An object a method struct may write: at most one composed model, nothing else merged in. */
  private isMethodObject(type: IObjectTypeReference): boolean {
    return (
      type.composedModels.length <= 1 &&
      !type.isNullable &&
      type.unmergedTypes.length === 0 &&
      type.properties.length > 0
    );
  }

  /** A composed model's embedded type: a non-nullable object model v1 writes, qualified. */
  private toEmbeddedName(composed: IModelTypeReference, context: IGoTypeContext): string | null {
    const definition = this.v1TypeService.findModel(composed.name, context);
    const isObject =
      definition !== undefined &&
      !composed.isNullable &&
      definition.wireUse !== ModelWireUse.request &&
      this.v1TypeService.resolveModelKind(definition, context) === GoModelKind.object;
    return isObject
      ? this.goTypeService.qualifyModelName(composed.name, composed.name, context)
      : null;
  }

  /**
   * What a property's Go type puts before its inline object's name: `[]` for a list, `map[string]`
   * for a map (M18 task 1423), else `''`.
   */
  private toHeldPrefix(type: TypeReference): string {
    if (type.kind === TypeReferenceKind.array) {
      return '[]';
    }
    return this.goTypeService.findMapValues(type) === null ? '' : 'map[string]';
  }

  /** A list's items or a map's values. */
  private findHeldItem(type: TypeReference): TypeReference | null {
    return type.kind === TypeReferenceKind.array
      ? type.items
      : this.goTypeService.findMapValues(type);
  }

  /** A plain inline object (`GoTypeService.isPlainInlineObject`), nullable or not. */
  private isInlineObject(type: TypeReference): type is IObjectTypeReference {
    return (
      type.kind === TypeReferenceKind.object &&
      this.goTypeService.isPlainInlineObject({ ...type, isNullable: false })
    );
  }
}
