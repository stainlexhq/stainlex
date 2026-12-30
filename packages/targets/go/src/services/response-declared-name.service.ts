import {
  type IEnumTypeReference,
  type IModelDefinition,
  type IPropertyModel,
  ModelWireUse,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import { goRootPackageScope } from '../constants/go-target.constant.js';
import { listResponseProperties } from '../constants/go-written-scope.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';
import type { IGoResponseStruct } from '../interfaces/i-go-response-struct.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { GoTypeService } from './go-type.service.js';
import type { ResponseTypeService } from './response-type.service.js';
import type { UnionService } from './union.service.js';

/** The fields a response struct's `JSON` metadata adds to one per field (H:ingress.go:95-104@8dd4897). */
const metadataExtraNames: readonly string[] = ['ExtraFields', 'raw'];

/** The methods every response struct declares besides its fields (H:ingress.go:95-110@8dd4897). */
const structMethodNames: readonly string[] = ['JSON', 'RawJSON', 'UnmarshalJSON'];

/**
 * Lists the names the v2 response surface declares, for the name-clash check and the surface
 * positions: a response struct's (a model's, an inline object's or a method's own), an enum's and
 * a union's, each as `ResponseStructService` writes it (moved out of it in M18 task 1342, unchanged
 * but for a list of inline objects' item structs, `ResponseInlineObjectService`).
 */
export class ResponseDeclaredNameService {
  /**
   * @param responseTypeService - says which fields are written, names fields and finds inline
   *   objects.
   * @param goTypeService - names enum constants and finds an open enum.
   * @param unionService - lists a union's names.
   */
  constructor(
    private readonly responseTypeService: ResponseTypeService,
    private readonly goTypeService: GoTypeService,
    private readonly unionService: UnionService,
  ) {}

  /**
   * Lists the names a declared open enum model declares in the root package: its alias and its
   * constants.
   *
   * @param definition - a declared open enum model v2 writes.
   * @param context - the SDK model and its naming.
   * @param source - what declares it, for the description.
   * @returns the names.
   */
  listOpenEnumNames(
    definition: IModelDefinition,
    context: IGoTypeContext,
    source: string,
  ): IGoDeclaredName[] {
    const enumType = this.goTypeService.toOpenEnum(definition, context);
    return enumType === null ? [] : this.listEnumNames(definition.name, enumType, context, source);
  }

  /**
   * Lists the names a declared object model's response struct declares, for the name-clash check:
   * its type in the root package; its fields, `JSON`, `RawJSON`, `UnmarshalJSON` and (when requests
   * use it too) `ToParam` on the type; the `JSON` metadata struct's fields, one per field plus
   * `ExtraFields` and `raw`, in a scope of its own; and its inline enums and unions.
   *
   * @param definition - a declared object model v2 writes, used in responses.
   * @param context - the SDK model and its naming.
   * @returns the names.
   */
  listStructNames(definition: IModelDefinition, context: IGoTypeContext): IGoDeclaredName[] {
    const { name } = definition;
    const source = `model ${name}`;
    return [
      ...this.listResponseStructNames(
        { name, properties: definition.properties, embeddedTypeName: null },
        source,
        context,
      ),
      ...(definition.wireUse === ModelWireUse.both
        ? [{ scope: `type ${name}`, name: 'ToParam', source }]
        : []),
    ];
  }

  /**
   * The names one response struct declares, a model's, an inline object's or a method's own: its
   * type, its fields and methods, its `JSON` metadata struct's fields and its inline types
   * (`listStructNames`).
   *
   * @param struct - its name, its properties, and the model it embeds, whose type's name is a field too.
   * @param source - what declares it, for the description.
   * @param context - the SDK model and its naming.
   * @returns the names.
   */
  listResponseStructNames(
    { name, properties: allProperties, embeddedTypeName }: Omit<IGoResponseStruct, 'description'>,
    source: string,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const properties = listResponseProperties(allProperties);
    const fieldNames = properties.map(({ wireName }) =>
      this.responseTypeService.toFieldName(wireName, context),
    );
    const embeddedNames = embeddedTypeName === null ? [] : [embeddedTypeName.replace(/^.*\./, '')];
    return [
      { scope: goRootPackageScope, name, source },
      ...[...fieldNames, ...structMethodNames, ...embeddedNames].map((member) => ({
        scope: `type ${name}`,
        name: member,
        source,
      })),
      ...[...fieldNames, ...metadataExtraNames].map((member) => ({
        scope: `type ${name}.JSON`,
        name: member,
        source,
      })),
      ...properties.flatMap((property) => this.listInlineTypeNames(property, name, context)),
    ];
  }

  /**
   * The names a field's written inline enum, union or object declares; an inline object's struct
   * declares a model's members (B1 review, finding 1).
   */
  private listInlineTypeNames(
    property: IPropertyModel,
    ownerName: string,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const { type, wireName } = property;
    const isWritten =
      this.responseTypeService.toResponseFieldType(property, ownerName, context) !== null;
    const inlineName = `${ownerName}${this.responseTypeService.toFieldName(wireName, context)}`;
    const source = `model ${ownerName} property ${wireName}`;
    const inlineObject = this.responseTypeService.responseInlineObjectService.findInlineObject(
      property,
      ownerName,
      context,
    );
    if (isWritten && type.kind === TypeReferenceKind.enum) {
      return this.listEnumNames(inlineName, type, context, source);
    }
    if (isWritten && inlineObject !== null) {
      return this.listResponseStructNames(
        {
          name: inlineObject.name,
          properties: inlineObject.type.properties,
          embeddedTypeName: null,
        },
        source,
        context,
      );
    }
    return isWritten && type.kind === TypeReferenceKind.union
      ? this.unionService.listUnionNames(`${inlineName}Union`, type, context, source)
      : [];
  }

  /**
   * Lists the names an enum declares in the root package: its type and its constants.
   *
   * @param typeName - the enum's type name.
   * @param type - the enum.
   * @param context - the SDK model and its naming.
   * @param source - what declares it, for the description.
   * @returns the names.
   */
  listEnumNames(
    typeName: string,
    type: IEnumTypeReference,
    context: IGoTypeContext,
    source: string,
  ): IGoDeclaredName[] {
    return [
      typeName,
      ...(this.goTypeService.toEnumConstantNames(type, typeName, context) ?? []),
    ].map((name) => ({ scope: goRootPackageScope, name, source }));
  }

  /**
   * The names a declared enum, open enum or union model declares; none for a model v2 does not write
   * (moved from `NameCollisionService` in task 636 B3, unchanged).
   *
   * @param definition - a declared model that is not an object.
   * @param kind - what v2 writes it as, or `null`.
   * @param context - the SDK model and its naming.
   * @returns the names.
   */
  listNonObjectModelNames(
    definition: IModelDefinition,
    kind: GoModelKind | null,
    context: IGoTypeContext,
  ): IGoDeclaredName[] {
    const type = definition.nonObjectType;
    const source = `model ${definition.name}`;
    if (kind === GoModelKind.openEnum) {
      return this.listOpenEnumNames(definition, context, source);
    }
    if (kind === GoModelKind.enum && type?.kind === TypeReferenceKind.enum) {
      return this.listEnumNames(definition.name, type, context, source);
    }
    return kind === GoModelKind.union && type?.kind === TypeReferenceKind.union
      ? this.unionService.listUnionNames(`${definition.name}Union`, type, context, source)
      : [];
  }
}
