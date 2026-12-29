import {
  type IModelDefinition,
  type IPropertyModel,
  type IUnionTypeReference,
  ModelWireUse,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IOutputFile, UnwritableSdkModelException } from '@stainlex/writer-kit';

import {
  goTarget,
  sharedPackageName,
  sharedReferencePattern,
} from '../constants/go-target.constant.js';
import {
  isDeclaredInResource,
  listResponseProperties,
  listWrittenMethods,
} from '../constants/go-written-scope.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import type { IGoMethodResponse } from '../interfaces/i-go-method-response.js';
import type { IGoResourceFileParts } from '../interfaces/i-go-resource-file-parts.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/** What a field typed by a `shared/constant` type starts with (A:message.go:5342@80df704). */
const constantPrefix = 'constant.';

/** What a field typed by a `time` type starts with (`time.Time`, H:build.go:115@8dd4897). */
const timePrefix = 'time.';

/**
 * Writes one resource's file in the v2 shape: its service, its methods, its models and its params
 * types (H:image.go@8dd4897, H:health.go@8dd4897, H:volume.go:151-169@8dd4897).
 *
 * @remarks
 * - The service and its methods are `GoServiceRenderer`'s, the same text on v1 but for the pointer.
 * - Then each declared model in model order: an object model's response struct
 *   (`ResponseStructService`, unless only requests use it) and its params form (unless only
 *   responses do, H:ingress.go:139-170@8dd4897); an enum model (`ResponseStructService`); a union
 *   model, `<Model>Union` (`UnionService`). Then each method's own response struct, in method
 *   order (`ResponseTypeService.toMethodResponse`), after the models as L places them
 *   (`CardProvisionResponse` after `SpendLimitDuration`, L:card.go:927-944@008aeaf; on v2 no file
 *   shows both, so the place is UNCONFIRMED). Then each method's params type. Params forms and
 *   params types are `ParamStructService`'s.
 * - Fields are in `orderSchemaFields` order. Only what `GoUnwritableShapeFinder` lets through reaches here.
 */
export class GoResourceFileService {
  /**
   * @param parts - the naming, type, struct, union, source and service-renderer services.
   */
  constructor(private readonly parts: IGoResourceFileParts) {}

  /**
   * Writes one resource's file.
   *
   * @param resource - a written resource, top-level or nested.
   * @param context - the SDK.
   * @returns the file, at `<prefix>.go`.
   */
  buildFile(resource: IGoWrittenResource, context: IGoSdkContext): IOutputFile {
    const { paramStructService } = this.parts;
    const models = this.listModels(resource, context);
    const methodParams = listWrittenMethods(resource.methods)
      .map((method) => paramStructService.buildMethodParams(resource, method, context))
      .filter((struct) => struct !== null);
    const methodResponses = listWrittenMethods(resource.methods)
      .map((method) => this.parts.responseTypeService.toMethodResponse(method, context))
      .filter((response) => response !== null);
    const sections = [
      this.parts.goServiceRenderer.renderService(resource, context),
      ...this.renderModels(models, context),
      ...methodResponses.map(({ name, type, mapType, embeddedTypeName }) =>
        mapType === null
          ? this.parts.responseStructService
              .renderStruct(
                { name, description: null, properties: type.properties, embeddedTypeName },
                context,
              )
              .join('\n\n')
          : `type ${name} ${mapType}`,
      ),
      ...methodParams.map((struct) => paramStructService.renderParamsStruct(struct, context)),
    ];
    const body = sections.join('\n\n');
    const imports = this.parts.goSourceService.renderImports([
      ...new Set([
        ...this.parts.goServiceRenderer.listImports(resource, context),
        ...this.listModelFileImports(models, context),
        ...this.listMethodResponseImports(methodResponses, context),
        ...methodParams.flatMap((struct) =>
          paramStructService.listImports(struct, context, context.modulePath),
        ),
        ...(sharedReferencePattern.test(body)
          ? [`${context.modulePath}/${sharedPackageName}`]
          : []),
      ]),
    ]);
    return {
      path: this.parts.goNamingService.goFileNameService.toSourceFilePath(
        resource.resourcePath,
        context,
      ),
      content: `${context.header}package ${context.packageName}\n\n${imports}${body}\n`,
    };
  }

  /**
   * Renders models' declarations: each model's response struct, enum or union, then its params form.
   *
   * @param models - declared models v2 writes.
   * @param context - the SDK, and the package being written.
   * @returns each model's sections, in model order.
   */
  renderModels(models: readonly IModelDefinition[], context: IGoSdkContext): string[] {
    return models.flatMap((definition) => this.renderModel(definition, context));
  }

  /**
   * Lists the packages models' declarations use, apart from the service's: `encoding/json`,
   * `apijson`, `respjson`, `shared/constant`, `time` and each params form's own.
   *
   * @param models - declared models v2 writes.
   * @param context - the SDK.
   * @returns the import paths, unsorted and without repeats.
   */
  listModelFileImports(models: readonly IModelDefinition[], context: IGoSdkContext): string[] {
    const { paramStructService } = this.parts;
    const paramForms = models
      .filter((definition) => this.isParamForm(definition, context))
      .map((definition) => paramStructService.buildParamForm(definition, context));
    return [
      ...new Set([
        ...models.flatMap((definition) => this.listModelImports(definition, context)),
        ...(models.some((definition) =>
          this.hasFieldPackageUse(definition, context, constantPrefix),
        )
          ? [`${context.modulePath}/shared/constant`]
          : []),
        ...(models.some((definition) => this.hasFieldPackageUse(definition, context, timePrefix))
          ? ['time']
          : []),
        ...paramForms.flatMap((struct) =>
          paramStructService.listImports(struct, context, context.modulePath),
        ),
      ]),
    ];
  }

  /**
   * The packages methods' own response structs use: `apijson` and `respjson`, `encoding/json` for an
   * inline union, and `shared/constant` and `time` by their fields, as a model's struct
   * (`listModelImports`, `hasFieldPackageUse`). A named map type uses none (`toMapType` writes only
   * untagged primitive values).
   */
  private listMethodResponseImports(
    responses: readonly IGoMethodResponse[],
    context: IGoSdkContext,
  ): string[] {
    const structs = responses.filter(({ mapType }) => mapType === null);
    const usesPackage = (typePrefix: string): boolean =>
      structs.some(({ name, type }) =>
        this.hasFieldOfPackage(type.properties, name, context, typePrefix),
      );
    const hasInlineUnion = structs.some(({ type }) =>
      listResponseProperties(type.properties).some(
        (property) => property.type.kind === TypeReferenceKind.union,
      ),
    );
    return structs.length === 0
      ? []
      : [
          ...(hasInlineUnion ? ['encoding/json'] : []),
          `${context.modulePath}/internal/apijson`,
          `${context.modulePath}/packages/respjson`,
          ...(usesPackage(constantPrefix) ? [`${context.modulePath}/shared/constant`] : []),
          ...(usesPackage(timePrefix) ? ['time'] : []),
        ];
  }

  /**
   * Whether a declared model's declarations use a package: a field of its response struct, or of a
   * union it writes, its own or inline, whose Go type starts with the package's prefix
   * (`constant.Text`, A:message.go:5342@80df704; `time.Time`, H:build.go:115@8dd4897).
   */
  private hasFieldPackageUse(
    definition: IModelDefinition,
    context: IGoSdkContext,
    typePrefix: string,
  ): boolean {
    const kind = this.parts.responseTypeService.toModelKind(definition, context);
    const type = definition.nonObjectType;
    if (kind === GoModelKind.union && type?.kind === TypeReferenceKind.union) {
      return this.hasUnionFieldOfPackage(type, context, typePrefix);
    }
    return (
      kind === GoModelKind.object &&
      definition.wireUse !== ModelWireUse.request &&
      this.hasFieldOfPackage(definition.properties, definition.name, context, typePrefix)
    );
  }

  /**
   * Whether a struct's response fields, its inline unions' or its inline objects' (each struct named
   * `<Owner><Field>`, or a list's item `<Owner><Singular>`), use a package.
   */
  private hasFieldOfPackage(
    properties: readonly IPropertyModel[],
    ownerName: string,
    context: IGoSdkContext,
    typePrefix: string,
  ): boolean {
    const { responseTypeService } = this.parts;
    return listResponseProperties(properties).some((property) => {
      const { type } = property;
      const goType = responseTypeService.toResponseFieldType(property, ownerName, context);
      const inlineObject = responseTypeService.responseInlineObjectService.findInlineObject(
        property,
        ownerName,
        context,
      );
      if (inlineObject !== null) {
        const { name, type: objectType } = inlineObject;
        return (
          goType !== null &&
          this.hasFieldOfPackage(objectType.properties, name, context, typePrefix)
        );
      }
      return (
        goType?.startsWith(typePrefix) === true ||
        (type.kind === TypeReferenceKind.union &&
          this.hasUnionFieldOfPackage(type, context, typePrefix))
      );
    });
  }

  /** Whether a written union declares a field whose Go type starts with a package's prefix. */
  private hasUnionFieldOfPackage(
    type: IUnionTypeReference,
    context: IGoSdkContext,
    typePrefix: string,
  ): boolean {
    return (
      this.parts.responseTypeService
        .listUnionFields(type, context)
        ?.some(({ goType }) => goType.startsWith(typePrefix)) === true
    );
  }

  /** The models declared in the resource, in model order. */
  private listModels(resource: IGoWrittenResource, context: IGoSdkContext): IModelDefinition[] {
    return context.model.models.filter(
      (definition) =>
        isDeclaredInResource(definition, resource) &&
        !definition.excludedTargets.includes(goTarget),
    );
  }

  /** One declared model's sections, by what it is written as. */
  private renderModel(definition: IModelDefinition, context: IGoSdkContext): string[] {
    const { responseStructService, responseTypeService, unionService } = this.parts;
    const kind = responseTypeService.toModelKind(definition, context);
    const type = definition.nonObjectType;
    if (kind === GoModelKind.enum) {
      return [responseStructService.renderEnumModel(definition, context)];
    }
    if (kind === GoModelKind.openEnum) {
      return [responseStructService.renderOpenEnumModel(definition, context)];
    }
    if (kind === GoModelKind.union && type?.kind === TypeReferenceKind.union) {
      return [unionService.renderUnion(`${definition.name}Union`, type, context)];
    }
    if (kind !== GoModelKind.object) {
      throw new UnwritableSdkModelException(goTarget, `model ${definition.name}`, 'its type');
    }
    return this.renderObjectModel(definition, context);
  }

  /** An object model's response struct and params form, by the sides that use it. */
  private renderObjectModel(definition: IModelDefinition, context: IGoSdkContext): string[] {
    return [
      ...(this.isResponseStruct(definition, context)
        ? [this.parts.responseStructService.renderModel(definition, context)]
        : []),
      ...(this.isParamForm(definition, context)
        ? [
            this.parts.paramStructService.renderParamsStruct(
              this.parts.paramStructService.buildParamForm(definition, context),
              context,
            ),
          ]
        : []),
    ];
  }

  /** Whether a model is written as a response struct: an object model responses use. */
  private isResponseStruct(definition: IModelDefinition, context: IGoSdkContext): boolean {
    return (
      definition.wireUse !== ModelWireUse.request &&
      this.parts.responseTypeService.toModelKind(definition, context) === GoModelKind.object
    );
  }

  /** Whether a model is written as a params form: an object model requests use. */
  private isParamForm(definition: IModelDefinition, context: IGoSdkContext): boolean {
    return (
      definition.wireUse !== ModelWireUse.response &&
      this.parts.responseTypeService.toModelKind(definition, context) === GoModelKind.object
    );
  }

  /**
   * The packages one model's response declarations use: `encoding/json` for `ToParam` and a
   * union's `As` methods, `apijson` for decoding, `respjson` for the metadata. A params form's are
   * `ParamStructService`'s.
   */
  private listModelImports(definition: IModelDefinition, context: IGoSdkContext): string[] {
    const apijson = `${context.modulePath}/internal/apijson`;
    const respjson = `${context.modulePath}/packages/respjson`;
    const kind = this.parts.responseTypeService.toModelKind(definition, context);
    if (kind === GoModelKind.union) {
      return ['encoding/json', apijson, respjson];
    }
    if (kind !== GoModelKind.object) {
      return [];
    }
    const hasInlineUnion = listResponseProperties(definition.properties).some(
      ({ type }) => type.kind === TypeReferenceKind.union,
    );
    const structImports = this.isResponseStruct(definition, context)
      ? [...(hasInlineUnion ? ['encoding/json'] : []), apijson, respjson]
      : [];
    return [
      ...(definition.wireUse === ModelWireUse.both ? ['encoding/json'] : []),
      ...structImports,
    ];
  }
}
