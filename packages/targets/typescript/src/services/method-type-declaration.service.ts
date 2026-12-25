import {
  findDeclaredResponseType,
  type IMethodModel,
  type IModelTypeReference,
  type IParameterModel,
  type IPrimitiveTypeReference,
  type IPropertyModel,
  isParameterRequiredInSignature,
  isParamsField,
  type IUnionTypeReference,
  ParameterLocation,
  PrimitiveKind,
  ResponseKind,
  type TypeReference,
  TypeReferenceKind,
} from '@stainlex/sdk-model';

import {
  findSpreadBodyUnion,
  findWholeBodyField,
  listParamsLocations,
} from '../constants/params-argument.constant.js';
import { paramDocPrefixByLocation } from '../constants/params-argument-names.constant.js';
import {
  findWrittenDiscriminator,
  findWrittenStreaming,
  resolveSplitParamsBase,
} from '../constants/streaming-method.constant.js';
import { TypeScriptDeclarationKind } from '../enums/typescript-declaration-kind.enum.js';
import type { IPageParamsBase } from '../interfaces/i-page-params-base.js';
import type { ITypeScope } from '../interfaces/i-type-scope.js';
import type { ITypeScriptDeclaration } from '../interfaces/i-typescript-declaration.js';
import type { TypeDeclarationService } from './type-declaration.service.js';
import type { TypePositionService } from './type-position.service.js';
import type { TypeScriptNamingService } from './typescript-naming.service.js';

/** The response kinds a method never resolves to as their schema's type: they are read as streams. */
export const streamedResponseKinds: readonly ResponseKind[] = [
  ResponseKind.sse,
  ResponseKind.jsonl,
];

/** The type of a dual-mode method's discriminator in `<Base>Base` (F14, AN-M2b 10). */
const discriminatorType: IPrimitiveTypeReference = {
  kind: TypeReferenceKind.primitive,
  primitive: PrimitiveKind.boolean,
  format: null,
  constraints: null,
  isNullable: false,
  isRecursionCut: false,
};

/**
 * Declares one method's own types (F6, F7, F14): its response type with an inferred name, its stream
 * event type with one, and its params type, split in four for a dual-mode streaming method, each with
 * its nested types.
 *
 * @remarks
 * A dual-mode method declares, as the reference SDK does (AN-M2b 10): `<Base>Base`, which holds every
 * field with the discriminator as an optional `boolean`, even when the spec requires it (so the
 * `?: false` of `<Base>NonStreaming` can extend it; UNCONFIRMED for a spec-required discriminator); `<Base>NonStreaming extends <Base>Base` with the
 * discriminator `?: false`; `<Base>Streaming extends <Base>Base` with it `: true`; and `<Base>`, their
 * union. The nested types stay in the params type name's namespace, where the SDK model names them,
 * which merges with the union when the base is that name.
 *
 * A response read as a stream (event stream or JSON Lines) is never typed by its schema: a written
 * stream is typed by its event type, and one whose streaming skips TypeScript is an unread
 * `Response` (MB-2), so its inferred response name is not declared.
 */
export class MethodTypeDeclarationService {
  /**
   * @param typeDeclarationService - declares each type and its nested types.
   * @param typePositionService - lists the models the event type uses.
   * @param typeScriptNamingService - writes the discriminator's property key.
   */
  constructor(
    private readonly typeDeclarationService: TypeDeclarationService,
    private readonly typePositionService: TypePositionService,
    private readonly typeScriptNamingService: TypeScriptNamingService,
  ) {}

  /**
   * Names a method's response-side types: its response type, then its stream event type.
   *
   * @param method - a method that declares its types.
   * @returns the names, in declaration order.
   */
  listResponseTypeNames(method: IMethodModel): string[] {
    const eventTypeName = findWrittenStreaming(method)?.eventTypeName ?? null;
    return [
      ...(this.isResponseDeclared(method) &&
      method.responseTypeName !== null &&
      findDeclaredResponseType(method) !== null
        ? [method.responseTypeName]
        : []),
      ...(eventTypeName === null ? [] : [eventTypeName]),
    ];
  }

  /**
   * Names a method's params types: its params type, or a dual-mode method's four split types.
   *
   * @param method - a method that declares its types.
   * @returns the names, in declaration order.
   */
  listParamsTypeNames(method: IMethodModel): string[] {
    const base = resolveSplitParamsBase(method);
    if (base !== null) {
      return [`${base}Base`, `${base}NonStreaming`, `${base}Streaming`, base];
    }
    return method.paramsTypeName === null ? [] : [method.paramsTypeName];
  }

  /**
   * Declares a method's response type when it has an inferred name and is not read as a stream,
   * then its stream event type when it has one, each with its nested types, in a response scope.
   *
   * @param method - a method that declares its types.
   * @param responseScope - a response scope.
   * @returns the declarations.
   */
  buildResponseDeclarations(
    method: IMethodModel,
    responseScope: ITypeScope,
  ): ITypeScriptDeclaration[] {
    const streaming = findWrittenStreaming(method);
    const eventTypeName = streaming?.eventTypeName ?? null;
    const { responseTypeName } = method;
    const responseType = findDeclaredResponseType(method);
    return [
      ...(this.isResponseDeclared(method) && responseTypeName !== null && responseType !== null
        ? this.buildNamedResponse(responseTypeName, responseType, responseScope)
        : []),
      ...(streaming === null || eventTypeName === null
        ? []
        : this.buildNamedResponse(eventTypeName, streaming.eventType, responseScope)),
    ];
  }

  /**
   * Declares a method's params type, or a dual-mode method's split types, with the nested types,
   * in a request scope. A paginated method's params type extends its page params and leaves out
   * the fields they declare (F13).
   *
   * @param method - a method that declares its types.
   * @param requestScope - a request scope.
   * @param pageParams - the page params the params type extends, from
   *   `PageParamsService.resolvePageParamsBase`, or `null`.
   * @param moduleAlias - the name the declaring file imports itself as (`MessagesAPI`), through
   *   which namespace `<Base>` re-declares a dual-mode method's two mode types (`hasModeAliases`).
   * @returns the declarations; none when the method has no params type.
   */
  buildParamsDeclarations(
    method: IMethodModel,
    requestScope: ITypeScope,
    pageParams: IPageParamsBase | null,
    moduleAlias: string,
  ): ITypeScriptDeclaration[] {
    const { paramsTypeName, parameters, paramsComposedModels } = method;
    if (paramsTypeName === null) {
      return [];
    }
    const spreadUnion = findSpreadBodyUnion(method);
    if (spreadUnion !== null) {
      return this.buildSpreadParams(paramsTypeName, method, spreadUnion, requestScope);
    }
    const base = resolveSplitParamsBase(method);
    const discriminator = base === null ? undefined : findWrittenDiscriminator(method);
    const fields = parameters
      .filter(
        (parameter) =>
          isParamsField(parameter) &&
          (parameter.location !== pageParams?.location ||
            !pageParams.wireNames.includes(parameter.wireName)),
      )
      // A body sent whole keeps the bare `Body param` doc (CF-M2c 7): no pinned TypeScript SDK
      // documents it with its schema's description, which Python writes (M18 task 1324).
      .map((field) =>
        field === discriminator
          ? { ...field, type: discriminatorType, isRequired: false, isSoftRequired: false }
          : {
              ...field,
              description: field.wireName === method.bodyParameterName ? null : field.description,
            },
      );
    const nested = this.typeDeclarationService.buildNestedNamespaces(
      paramsTypeName,
      this.toParamsProperties(fields),
      requestScope,
    );
    const declare = (name: string): ITypeScriptDeclaration =>
      this.extendPageParams(
        this.buildParamsDeclaration(name, fields, paramsComposedModels, requestScope),
        pageParams,
      );
    if (base === null || discriminator === undefined) {
      return [declare(paramsTypeName), ...nested];
    }
    const key = this.typeScriptNamingService.toPropertyKey(discriminator.name);
    return [declare(`${base}Base`), ...this.buildModeDeclarations(base, key, nested, moduleAlias)];
  }

  /**
   * Declares what a dual-mode method adds after `<Base>Base` (AN-M2b 10): `<Base>NonStreaming` and
   * `<Base>Streaming`, their union `<Base>`, and the nested-type namespaces with the two mode aliases.
   *
   * @param base - the split params types' base name.
   * @param key - the discriminator's property key.
   * @param nested - the params type's nested-type namespaces.
   * @param moduleAlias - the name the file imports itself as.
   * @returns the declarations, in order.
   */
  private buildModeDeclarations(
    base: string,
    key: string,
    nested: readonly ITypeScriptDeclaration[],
    moduleAlias: string,
  ): ITypeScriptDeclaration[] {
    const { typeDeclarationService } = this;
    return [
      typeDeclarationService.buildModeInterface(`${base}NonStreaming`, base, `${key}?: false;`),
      typeDeclarationService.buildModeInterface(`${base}Streaming`, base, `${key}: true;`),
      {
        kind: TypeScriptDeclarationKind.typeAlias,
        name: base,
        isExported: true,
        docComment: null,
        heritage: null,
        members: [],
        initializer: `${base}NonStreaming | ${base}Streaming`,
      },
      ...typeDeclarationService.addModeAliases(base, nested, moduleAlias),
    ];
  }

  /**
   * Declares a method's params type as an exported interface, extending the models its body
   * composes, or as a type alias of the intersection when an interface cannot extend them.
   *
   * @param name - the params type's name, for example `AccountCreateParams`.
   * @param parameters - the parameters it holds: every non-positional one, in SDK model order. A
   *   soft-required one is a required field (F6).
   * @param composedModels - the models the body composes, `IMethodModel.paramsComposedModels`.
   * @param scope - a request scope: a model with a params model is written as it, and a model used
   *   on both sides as its Param form (TS-2). Holds every declared model of the SDK model, which says
   *   what an interface can extend.
   * @returns the declaration.
   */
  buildParamsDeclaration(
    name: string,
    parameters: readonly IParameterModel[],
    composedModels: readonly IModelTypeReference[],
    scope: ITypeScope,
  ): ITypeScriptDeclaration {
    const source = {
      properties: this.toParamsProperties(
        parameters,
        listParamsLocations(parameters, composedModels).length > 1,
      ),
      additionalProperties: null,
      isClosed: false,
      composedModels,
      unmergedTypes: [],
      objectConstraints: null,
    };
    return this.typeDeclarationService.buildObjectDeclaration(name, null, source, scope);
  }

  /**
   * Makes a params type extend its page params (F13): an interface lists them first among what it
   * extends, and a type alias of an intersection intersects them too.
   *
   * @param declaration - the params type, as `buildParamsDeclaration` declares it.
   * @param pageParams - the page params it extends, or `null` for none.
   * @returns the declaration extending them, or the same declaration when there are none.
   */
  private extendPageParams(
    declaration: ITypeScriptDeclaration,
    pageParams: IPageParamsBase | null,
  ): ITypeScriptDeclaration {
    if (pageParams === null) {
      return declaration;
    }
    const { typeName } = pageParams;
    return declaration.kind === TypeScriptDeclarationKind.interface
      ? { ...declaration, heritage: [typeName, declaration.heritage].filter(Boolean).join(', ') }
      : { ...declaration, initializer: `${typeName} & ${declaration.initializer ?? '{}'}` };
  }

  /**
   * Reads a params type's fields as the properties of its interface: each keyed by the name the SDK
   * gives it, required when the signature requires it (`isParameterRequiredInSignature`),
   * documented by its description, led by where it travels when the params object mixes locations, with
   * no Terraform data.
   *
   * @param parameters - the non-positional parameters, in SDK model order.
   * @param isMixed - whether the params object mixes locations (`listParamsLocations`), so each
   *   field's doc comment says where it travels (`toParamDoc`).
   * @returns one property per parameter, in the same order.
   */
  toParamsProperties(parameters: readonly IParameterModel[], isMixed = false): IPropertyModel[] {
    return parameters.map((parameter) => ({
      wireName: parameter.name,
      specPointer: parameter.specPointer,
      type: parameter.type,
      isRequired: isParameterRequiredInSignature(parameter),
      isReadOnly: false,
      isWriteOnly: false,
      description: this.toParamDoc(parameter, isMixed),
      example: null,
      paginationPurpose: parameter.paginationPurpose,
      deprecation: parameter.deprecation,
      excludedTargets: parameter.excludedTargets,
      terraform: null,
      cliDataAliases: [],
    }));
  }

  /**
   * Writes a params field's doc comment: its description alone in a params object of one location;
   * in a mixed one, `<Location> param: <description>`, or the bare `<Location> param` with no
   * description, as the reference SDK writes it (`MitigationListParams.account_id`,
   * `LogoMatchDownloadParams.account_id`).
   *
   * @param parameter - the params field.
   * @param isMixed - whether the params object mixes locations.
   * @returns the doc comment text, or `null` for an undescribed field of a one-location params object.
   */
  private toParamDoc(parameter: IParameterModel, isMixed: boolean): string | null {
    return isMixed
      ? this.prefixParamDoc(parameter.location, parameter.description)
      : parameter.description;
  }

  /**
   * Leads a doc comment with where the field travels: `<Location> param: <description>`, or the bare
   * `<Location> param` when there is no description. A location with no prefix gets the description
   * alone.
   */
  private prefixParamDoc(location: ParameterLocation, description: string | null): string | null {
    const prefix = paramDocPrefixByLocation.get(location);
    if (prefix === undefined) {
      return description;
    }
    return description === null ? prefix : `${prefix}: ${description}`;
  }

  /**
   * Lists the declared models a method's stream event type uses.
   *
   * @param method - the method.
   * @param responseScope - a response scope.
   * @returns the model names, with repeats; none when the method does not stream in TypeScript.
   */
  listEventModelNames(method: IMethodModel, responseScope: ITypeScope): string[] {
    const streaming = findWrittenStreaming(method);
    return streaming === null
      ? []
      : this.typePositionService.listModelNames(streaming.eventType, responseScope);
  }

  /**
   * Declares the params type of a whole union body spread into its variants
   * (`findSpreadBodyUnion`, CF-M2c 2): `export type <Params> = <Params>.<Variant> | …`, and in
   * `export declare namespace <Params>` one interface per variant holding its required fields, then
   * the other params fields, then its optional fields, each doc comment saying where it travels.
   *
   * @param paramsTypeName - the params type's name.
   * @param method - the method; its other params fields travel in the path or a header.
   * @param union - the body's union, whose variants are inline objects.
   * @param requestScope - a request scope.
   * @returns the type alias, then the namespace of the variants and their nested types.
   */
  private buildSpreadParams(
    paramsTypeName: string,
    method: IMethodModel,
    union: IUnionTypeReference,
    requestScope: ITypeScope,
  ): ITypeScriptDeclaration[] {
    const wholeBody = findWholeBodyField(method);
    const others = method.parameters.filter(
      (parameter) => isParamsField(parameter) && parameter !== wholeBody,
    );
    const spread = this.toSpreadUnion(union, others);
    const nested = this.typeDeclarationService.buildNestedNamespaces(
      paramsTypeName,
      [{ type: spread, specPointer: wholeBody?.specPointer ?? method.specPointer }],
      requestScope,
    );
    return [
      {
        kind: TypeScriptDeclarationKind.typeAlias,
        name: paramsTypeName,
        isExported: true,
        docComment: null,
        heritage: null,
        members: [],
        initializer: this.typeDeclarationService.renderType(spread, requestScope),
      },
      // `buildNestedNamespaces` names the namespace of the variants after the root it is given, so
      // the declaration named `paramsTypeName` is that namespace; it becomes `declare namespace`, as
      // CF-M2c 2 writes it. `ResourceFileService` leaves both namespace kinds out of the re-exports.
      ...nested.map((declaration) =>
        declaration.name === paramsTypeName
          ? { ...declaration, kind: TypeScriptDeclarationKind.namespace }
          : declaration,
      ),
    ];
  }

  /**
   * Adds the other params fields to each variant of a spread body union, between the variant's
   * required and optional fields, and starts each variant field's doc comment with `Body param:`.
   *
   * @param union - the body's union.
   * @param others - the other params fields, in SDK model order.
   * @returns the union with every object variant completed.
   */
  private toSpreadUnion(
    union: IUnionTypeReference,
    others: readonly IParameterModel[],
  ): IUnionTypeReference {
    const otherProperties = this.toParamsProperties(others, true);
    const toBodyField = (property: IPropertyModel): IPropertyModel => ({
      ...property,
      description: this.prefixParamDoc(ParameterLocation.body, property.description),
    });
    return {
      ...union,
      variants: union.variants.map((variant) => {
        const { type } = variant;
        if (type.kind !== TypeReferenceKind.object) {
          return variant;
        }
        const required = type.properties.filter(({ isRequired }) => isRequired);
        const optional = type.properties.filter(({ isRequired }) => !isRequired);
        const properties = [
          ...required.map(toBodyField),
          ...otherProperties,
          ...optional.map(toBodyField),
        ];
        return { ...variant, type: { ...type, properties } };
      }),
    };
  }

  /** Whether a method's response is typed by its schema: it is not read as a stream. */
  private isResponseDeclared(method: IMethodModel): boolean {
    return !streamedResponseKinds.includes(method.responseKind);
  }

  /** Declares a named response-side type and its nested types. */
  private buildNamedResponse(
    name: string,
    type: TypeReference,
    responseScope: ITypeScope,
  ): ITypeScriptDeclaration[] {
    return [
      this.typeDeclarationService.buildResponseDeclaration(name, type, responseScope),
      ...this.typeDeclarationService.buildNestedNamespaces(
        name,
        this.typeDeclarationService.toResponseHolders(type, null),
        responseScope,
      ),
    ];
  }
}
