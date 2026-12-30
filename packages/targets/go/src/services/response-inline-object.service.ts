import {
  type IModelTypeReference,
  type IObjectTypeReference,
  type IPropertyModel,
  ModelWireUse,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { isGoUnknownType } from '../constants/go-unknown-type.constant.js';
import { listResponseProperties } from '../constants/go-written-scope.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import type { IGoInlineObject } from '../interfaces/i-go-inline-object.js';
import type { IGoMethodResponse } from '../interfaces/i-go-method-response.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoNamingService } from './go-naming.service.js';
import type { GoTypeService } from './go-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';

/**
 * Says which inline objects of a v2 response v2 writes as structs of their own, and names them: one
 * rule for the field types, the struct writer, the import check and the name-clash check (moved out
 * of `ResponseTypeService` in M18 task 1342, which added the list items).
 *
 * @remarks
 * - **An inline object** is the struct `<Owner><Field>` (`GPU InstanceGPU`,
 *   H:instance.go:673, 787@8dd4897; `Network InstanceNetwork`, :687, 818).
 * - **A list of inline objects** is `[]<Owner><Singular>`, the item's own inline types named under
 *   that singular (`AlbumListResponseAlbumArtist`). UNCONFIRMED on v2: no admitted pin shows a list
 *   of inline objects in a v2 response (openai-go's are Castiron output, D103 item 2). Written by
 *   analogy with v2's params lists (`Requests []MessageBatchNewParamsRequest`, its
 *   `MessageBatchNewParamsRequestParams`, A:messagebatch.go:493, 506, 534@80df704;
 *   `Inject []InstanceNewParamsCredentialInject`, H:instance.go:1487, 1504-1548@8dd4897), not v1's
 *   response rule, which names the item's own types under the plural (`V1InlineObjectService`). The
 *   maintainer's ruling on task 1342, option (a).
 * - **A nullable inline object** is its struct `<Owner><Field>` (`Logprobs
 *   ChatCompletionChunkChoiceLogprobs`, OG:chatcompletion.go:665, 794@a157b3db, whose older tag is
 *   `json:"…,nullable"`) tagged `api:"nullable"`, as a nullable struct field is today (`GPU
 *   GPUResourceStatus \`json:"gpu" api:"nullable"\``, H:resource.go:358@8dd4897; M18 task 1423),
 *   UNCONFIRMED: no pin tags a nullable inline object `api:"nullable"` (ruling R48).
 * - **A map of inline objects** is `map[string]<Owner><Singular>`, nullable or not, named as a
 *   list's items: v2's params map (`Credentials map[string]InstanceNewParamsCredential`,
 *   H:instance.go:1444@8dd4897) in a response, UNCONFIRMED (M18 task 1423, ruling R37).
 * - A list or map of nullable inline objects is refused.
 */
export class ResponseInlineObjectService {
  /**
   * @param responseTypeService - writes each field's type, which may be an inline object again, and
   *   names fields.
   * @param goTypeService - recognises a plain inline object.
   * @param goNamingService - names a list's item after its singular.
   */
  constructor(
    private readonly responseTypeService: ResponseTypeService,
    private readonly goTypeService: GoTypeService,
    private readonly goNamingService: GoNamingService,
  ) {}

  /**
   * Finds the inline object a response field holds, plainly (an object that is not a map), as a
   * list's items or as a map's values (plain, non-nullable inline objects), and names its struct; whether v2 writes it
   * is `toHeldObjectType`'s.
   *
   * @param property - a response field's property.
   * @param ownerName - the struct's type name, which the inline object is named under.
   * @param context - the SDK model and its naming.
   * @returns the inline object, or `null` when the field holds none.
   */
  findInlineObject(
    property: IPropertyModel,
    ownerName: string,
    context: IGoTypeContext,
  ): IGoInlineObject | null {
    const { type, wireName } = property;
    if (
      type.kind === TypeReferenceKind.object &&
      type.additionalProperties === null &&
      !isGoUnknownType(type)
    ) {
      const fieldName = this.responseTypeService.toFieldName(wireName, context);
      const name = `${ownerName}${fieldName}`;
      return { name, ownerName: name, type, typePrefix: '' };
    }
    const held =
      type.kind === TypeReferenceKind.array ? type.items : this.goTypeService.findMapValues(type);
    if (held === null || !this.goTypeService.isPlainInlineObject(held)) {
      return null;
    }
    const itemName = this.goNamingService.toListItemName(wireName, context.namingContext);
    const typePrefix = type.kind === TypeReferenceKind.array ? '[]' : 'map[string]';
    const name = `${ownerName}${itemName}`;
    return { name, ownerName: name, type: held, typePrefix };
  }

  /**
   * Writes the Go type of a field holding an inline object: the struct's name, after `[]` for a
   * list's items (`toInlineObjectType`).
   *
   * @param inlineObject - what `findInlineObject` found.
   * @param context - the SDK model and its naming.
   * @returns the Go type, or `null` when v2 does not write the struct.
   */
  toHeldObjectType(inlineObject: IGoInlineObject, context: IGoTypeContext): string | null {
    const { name, type, typePrefix } = inlineObject;
    return this.toInlineObjectType(type, name, context) === null ? null : `${typePrefix}${name}`;
  }

  /**
   * Writes an inline object as its own struct when it is a plain object, nullable or not, whose every
   * response field v2 writes, the struct's own fields named for it. Nested inline objects and enums
   * follow the same rule one level down: UNCONFIRMED beyond H's one level, a composition of the
   * pinned owner-plus-field rule.
   *
   * @param type - the inline object.
   * @param inlineName - its Go type name.
   * @param context - the SDK model and its naming.
   * @returns the name, or `null` when v2 does not write it.
   */
  toInlineObjectType(
    type: IObjectTypeReference,
    inlineName: string,
    context: IGoTypeContext,
  ): string | null {
    const isWritten =
      this.goTypeService.isPlainInlineObject({ ...type, isNullable: false }) &&
      listResponseProperties(type.properties).every(
        (property) =>
          this.responseTypeService.toResponseFieldType(property, inlineName, context) !== null,
      );
    return isWritten ? inlineName : null;
  }

  /**
   * Writes a method's own response struct: its fields by the inline-object rule, and the one declared
   * object model its `allOf` composes, embedded last, as v1 writes it (`AgencyGetResponse` embeds
   * `shared.ResponseWrapper`, O:agency.go:49-53@f279718), UNCONFIRMED on v2: no v2 pin has one.
   *
   * @param type - the response or page item object.
   * @param name - the struct's name.
   * @param context - the SDK model and its naming.
   * @returns the struct; or `null` for a nullable object (M18 task 1423, ruling R49), more than one
   *   composed model, one that v2 does not write as a response struct, or a field it does not write.
   */
  toMethodStruct(
    type: IObjectTypeReference,
    name: string,
    context: IGoTypeContext,
  ): IGoMethodResponse | null {
    const [composed, ...others] = type.composedModels;
    const embeddedTypeName = composed === undefined ? null : this.toEmbeddedName(composed, context);
    const isWritten =
      !type.isNullable &&
      others.length === 0 &&
      (composed === undefined) === (embeddedTypeName === null) &&
      this.toInlineObjectType({ ...type, composedModels: [] }, name, context) !== null;
    return isWritten ? { name, type, mapType: null, embeddedTypeName } : null;
  }

  /** The Go type a composed model is embedded as, or `null` when v2 does not write its response struct. */
  private toEmbeddedName(
    { name, isNullable }: IModelTypeReference,
    context: IGoTypeContext,
  ): string | null {
    const definition = this.responseTypeService.findModel(name, context);
    const isEmbeddable =
      definition !== undefined &&
      !isNullable &&
      definition.wireUse !== ModelWireUse.request &&
      this.responseTypeService.toModelKind(definition, context) === GoModelKind.object;
    return isEmbeddable ? this.goTypeService.qualifyModelName(name, name, context) : null;
  }
}
