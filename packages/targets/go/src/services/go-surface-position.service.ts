import { type IMethodModel, type IModelDefinition, ModelWireUse } from '@stainlex/sdk-model';
import {
  buildSurfacePositionsFile,
  type IOutputFile,
  type ISurfacePosition,
} from '@stainlex/writer-kit';

import {
  goRootPackageScope,
  goTarget,
  sharedPackageName,
} from '../constants/go-target.constant.js';
import {
  isDeclaredInResource,
  isSharedModel,
  listWrittenMethods,
  listWrittenResources,
} from '../constants/go-written-scope.constant.js';
import { GoModelKind } from '../enums/go-model-kind.enum.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoDeclaredForm } from '../interfaces/i-go-declared-form.js';
import type { IGoDeclaredName } from '../interfaces/i-go-declared-name.js';
import type { IGoSdkContext } from '../interfaces/i-go-sdk-context.js';
import type { IGoSurfacePositionParts } from '../interfaces/i-go-surface-position-parts.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';

/**
 * Records where each type and enum value the Go writer declares sits on the wire, in the
 * surface-positions sidecar (F41, design 3 §10.2), at the path the surface reader lists it at: its
 * name in the root package, and `shared.<Name>` too for a `$shared` model, which the root package
 * aliases.
 *
 * @remarks
 * Positions come from the SDK model, through the naming calls the writer renders with, so each
 * nested type and enum constant is recorded with the form that declares it:
 * - a declared model's response form is `response` (an enum, open enum or union written once is its
 *   wire use), its params form `request`;
 * - a method's params struct is `request`, its own response struct `response`.
 * v2 lists its names as its name-collision check does (`ResponseDeclaredNameService`,
 * `ParamStructService`); v1 through `GoV1DeclaredNameService`. A struct field takes its struct's
 * position when read.
 */
export class GoSurfacePositionService {
  /**
   * @param parts - the v1 and v2 naming services the forms are named with.
   */
  constructor(private readonly parts: IGoSurfacePositionParts) {}

  /**
   * Builds the sidecar of a written SDK.
   *
   * @param sdk - the SDK model as written, and its naming.
   * @returns `.stainlex/surface-positions.json`.
   */
  buildFile(sdk: IGoSdkContext): IOutputFile {
    const resources = listWrittenResources(sdk.model.resources);
    const models = sdk.model.models.filter(
      (definition) =>
        !definition.excludedTargets.includes(goTarget) &&
        resources.some((resource) => isDeclaredInResource(definition, resource)),
    );
    const sharedContext = { ...sdk, isSharedPackage: true };
    const sharedForms = sdk.model.models
      .filter(isSharedModel)
      .flatMap((definition) => this.listModelForms(definition, sharedContext));
    const forms = [
      ...models.flatMap((definition) => this.listModelForms(definition, sdk)),
      ...resources.flatMap((resource) =>
        listWrittenMethods(resource.methods).flatMap((method) =>
          this.listMethodForms(resource, method, sdk),
        ),
      ),
    ];
    return buildSurfacePositionsFile([
      ...forms.flatMap(({ names, position }) => names.map((path) => ({ path, position }))),
      ...sharedForms.flatMap(({ names, position }): ISurfacePosition[] =>
        names.flatMap((name) => [
          { path: `${sharedPackageName}.${name}`, position },
          { path: name, position },
        ]),
      ),
    ]);
  }

  /**
   * Lists the forms a declared model is written as, on the SDK's surface.
   *
   * @param definition - the declared model.
   * @param context - the SDK model and its naming.
   * @returns its forms.
   */
  private listModelForms(definition: IModelDefinition, context: IGoTypeContext): IGoDeclaredForm[] {
    if (context.namingContext.surface === GoSurface.v1) {
      return this.parts.goV1DeclaredNameService.listModelForms(definition, context);
    }
    const { responseDeclaredNameService, paramStructService, responseTypeService } = this.parts;
    const kind = responseTypeService.toModelKind(definition, context);
    if (kind !== GoModelKind.object) {
      const names = responseDeclaredNameService.listNonObjectModelNames(definition, kind, context);
      return [{ names: toRootNames(names), position: definition.wireUse }];
    }
    const source = `model ${definition.name}`;
    return [
      ...(definition.wireUse === ModelWireUse.request
        ? []
        : [
            {
              names: toRootNames(responseDeclaredNameService.listStructNames(definition, context)),
              position: ModelWireUse.response,
            },
          ]),
      ...(definition.wireUse === ModelWireUse.response
        ? []
        : [
            {
              names: toRootNames(
                paramStructService.listParamsStructNames(
                  paramStructService.buildParamForm(definition, context),
                  context,
                  source,
                ),
              ),
              position: ModelWireUse.request,
            },
          ]),
    ];
  }

  /**
   * Lists the forms a written method declares: its params struct and its own response struct.
   *
   * @param resource - the method's resource.
   * @param method - the method.
   * @param context - the SDK model and its naming.
   * @returns its forms.
   */
  private listMethodForms(
    resource: IGoWrittenResource,
    method: IMethodModel,
    context: IGoTypeContext,
  ): IGoDeclaredForm[] {
    if (context.namingContext.surface === GoSurface.v1) {
      return this.parts.goV1DeclaredNameService.listMethodForms(resource, method, context);
    }
    const { responseDeclaredNameService, paramStructService, responseTypeService } = this.parts;
    const source = `method ${resource.resourcePath.join('.')}.${method.name}`;
    const struct = paramStructService.buildMethodParams(resource, method, context);
    const response = responseTypeService.toMethodResponse(method, context);
    return [
      ...(struct === null
        ? []
        : [
            {
              names: toRootNames(paramStructService.listParamsStructNames(struct, context, source)),
              position: ModelWireUse.request,
            },
          ]),
      ...(response === null
        ? []
        : [
            {
              names: toRootNames(
                responseDeclaredNameService.listResponseStructNames(
                  response.name,
                  response.type.properties,
                  source,
                  context,
                ),
              ),
              position: ModelWireUse.response,
            },
          ]),
    ];
  }
}

/**
 * Keeps the names a v2 listing declares in its package: a type's members are listed in the type's
 * own scope, and are no declarations of the package.
 *
 * @param declared - the names a v2 listing gives.
 * @returns the package-level names, in order.
 */
function toRootNames(declared: readonly IGoDeclaredName[]): string[] {
  return declared.filter(({ scope }) => scope === goRootPackageScope).map(({ name }) => name);
}
