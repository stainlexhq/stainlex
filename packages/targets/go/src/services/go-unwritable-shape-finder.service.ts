import {
  ArrayFormat,
  type IGoTargetModel,
  type IMethodModel,
  type IParameterModel,
  type ISdkModel,
  isParameterFilledBySdk,
  ParameterLocation,
  PrimitiveKind,
  RequestEncoding,
} from '@stainlex/sdk-model';
import type { ITargetInspection, IUnwritableShape } from '@stainlex/writer-kit';

import {
  goClientNamePattern,
  goKeywords,
  goPackageNamePattern,
} from '../constants/go-keywords.constant.js';
import { GoSurface } from '../enums/go-surface.enum.js';
import type { IGoUnwritableShapeFinderParts } from '../interfaces/i-go-unwritable-shape-finder-parts.js';
import type { IGoNamingContext } from '../interfaces/i-go-naming-context.js';
import type { IGoTypeContext } from '../interfaces/i-go-type-context.js';
import type { IGoWrittenResource } from '../interfaces/i-go-written-resource.js';
import { isGoOptionNameTaken } from '../constants/go-taken-option-names.constant.js';
import { isStreamOnly } from '../constants/go-streaming.constant.js';
import { goTarget, resolveGoClientName } from '../constants/go-target.constant.js';
import { listUnwrittenContentParts, withoutRawBody } from '../constants/go-raw-content.constant.js';
import { listClientBehaviourRefusals } from '../constants/go-client-behaviour-refusal.constant.js';
import { listWebhookRefusals } from '../constants/go-webhook-refusal.constant.js';
import {
  listProblemParameterTypes,
  listWrittenMethods,
  listWrittenResources,
  toGoNotYetWrittenShape,
  writtenHttpMethods,
} from '../constants/go-written-scope.constant.js';

/**
 * Finds every shape of the SDK model the Go writer does not write (M5b task 460, replacing the
 * walking skeleton's scope check of M4 task 326), so core reports each as `Unsupported/NotYetWritten`
 * and does not build the target (design §3C): a shape is written or refused here, never dropped. It
 * is the one source of the Go refusals and findings.
 *
 * @remarks
 * - The shapes are the package and module path, the surface options, the client, each written
 *   resource and its methods, each declared model (`GoModelShapeFinder`), and the names declared
 *   twice (`NameCollisionService`; v1's narrower check from task 464). Each goes through `toGoNotYetWrittenShape`.
 * - The findings are the behaviours the client could carry but the writer leaves out
 *   (`Unsupported/BehaviourNotWritten`, `GoBehaviourWarningService`), `Go/NameNotAllowed` (Note) for
 *   an enum value no pin names beside its refused enum (Go plan correction 5), and
 *   `Config/NotYetHonoured` (Error) for each use of `x-stainless-nominal` or
 *   `x-stainless-go-rename-response-model` beside its refused shape (design §3.2).
 * - `Go/AddedParamsSuffix` and `Go/SchemaVariantTypeNotSupported` stay unraised. A params type
 *   "gains" `Param` in one build only under `remove_params_suffix`, for a model shared by params and
 *   responses, which keeps the suffix (targets/go.md, `remove_params_suffix`); that key is refused
 *   (`Config/NotYetHonoured`) and the writer gives every params form `<Model>Param`
 *   (`GoTypeService.toParamFormName`), so whoever honours `remove_params_suffix` raises the Warning
 *   with it. The catalogue names no variant type Stainless's Go refuses, and the variants stainlex
 *   refuses are its own gaps, refused as shapes. Raising either now would invent a trigger.
 */
export class GoUnwritableShapeFinder {
  /**
   * @param parts - the type, naming, module path, surface and model services it asks.
   */
  constructor(private readonly parts: IGoUnwritableShapeFinderParts) {}

  /**
   * Inspects the SDK model in one pass.
   *
   * @param model - the SDK model.
   * @returns the shapes (`listShapes`, then the rename extension's), and the findings: the
   *   behaviour Warnings, the `Go/NameNotAllowed` Notes, the README Note, then the `Config/NotYetHonoured` Errors.
   * @throws TargetConfigurationException as `listShapes` does.
   */
  inspect(model: ISdkModel): ITargetInspection {
    const { goBehaviourWarningService, goModelShapeFinder } = this.parts;
    const extensions = goModelShapeFinder.findUnhonouredExtensions(model);
    return {
      shapes: [...this.listShapes(model), ...extensions.shapes],
      warnings: [
        ...goBehaviourWarningService.listWarnings(model),
        ...goBehaviourWarningService.listNameNotes(model),
        ...extensions.warnings,
      ],
    };
  }

  /**
   * Lists the shapes in model order: the package, the client, each written resource and its
   * methods, then each model.
   *
   * @param model - the SDK model.
   * @returns the shapes, each once.
   * @throws TargetConfigurationException (`Go/ConflictingSurfaceOptions`) when `code_style` and
   *   `enable_v2` name different surfaces, or (`Go/ModulePathConflict`) when the module path keys
   *   disagree.
   */
  private listShapes(model: ISdkModel): IUnwritableShape[] {
    const resources = listWrittenResources(model.resources);
    const surface = this.parts.surfaceSelectionService.selectSurface(model.goTarget);
    const typeContext: IGoTypeContext = { model, namingContext: { casing: model.casing, surface } };
    return [
      ...this.listPackageShapes(model),
      ...this.listSurfaceShapes(model, surface),
      ...this.listClientShapes(model, surface),
      ...resources.flatMap((resource) => [
        ...this.listResourceShapes(resource, typeContext.namingContext),
        ...listWrittenMethods(resource.methods).flatMap((method) => [
          ...this.listMethodShapes(resource, method, typeContext),
          ...this.parts.goStreamingMethodService.listShapes(resource, method, typeContext),
          ...this.parts.v1PaginationSchemeService.listShapes(resource, method, typeContext),
        ]),
      ]),
      ...model.models
        .filter(({ excludedTargets }) => !excludedTargets.includes(goTarget))
        .flatMap((definition) =>
          this.parts.goModelShapeFinder.listModelShapes(definition, resources, typeContext),
        ),
      ...(surface === GoSurface.v2
        ? this.parts.nameCollisionService.listCollisions(typeContext)
        : this.parts.nameCollisionService.listV1Collisions(typeContext)
      ).map((description) => toGoNotYetWrittenShape(description, null, null)),
    ];
  }

  /**
   * The package name and the module path, which the config must give or the production repository
   * derive (F23), and a client name that is no exported Go identifier (`goClientNamePattern`).
   */
  private listPackageShapes(model: ISdkModel): IUnwritableShape[] {
    const modulePathShape = this.findModulePathShape(model.goTarget);
    const clientName = resolveGoClientName(model.goTarget);
    const packageName = model.goTarget?.packageName;
    const isValidPackageName =
      packageName !== undefined &&
      goPackageNamePattern.test(packageName) &&
      !goKeywords.includes(packageName);
    return [
      ...(isValidPackageName
        ? []
        : [
            toGoNotYetWrittenShape(
              'a Go package name that is a Go identifier',
              null,
              'targets.go.package_name',
            ),
          ]),
      ...(modulePathShape === null ? [] : [modulePathShape]),
      ...(goClientNamePattern.test(clientName)
        ? []
        : [
            toGoNotYetWrittenShape(
              `client name ${clientName}, which is no exported Go identifier`,
              null,
              'targets.go.options.client_name',
            ),
          ]),
    ];
  }

  /**
   * The module path's shape: none resolves, because none of `module_path`,
   * `go_module_path_override` and `production_repo` gives one. The two keys disagreeing is not a
   * shape but `Go/ModulePathConflict`, which `resolveModulePath` throws (F23 acceptance 5).
   *
   * @throws TargetConfigurationException (`Go/ModulePathConflict`) when the two keys disagree.
   */
  private findModulePathShape(goTargetModel: IGoTargetModel | null): IUnwritableShape | null {
    return this.parts.modulePathService.resolveModulePath(goTargetModel) === null
      ? toGoNotYetWrittenShape(
          'a module path: set module_path, go_module_path_override or production_repo',
          null,
          'targets.go.options.go_module_path_override',
        )
      : null;
  }

  /**
   * What the surface options ask for that is not written yet (none when `targets.go` is absent),
   * and the `indices` query array format on v2: H's v2 `apiquery` panics when it builds that
   * format's encoder (H:internal/apiquery/encoder.go:305-306@8dd4897; `runtime/v2/internal/apiquery/encoder.go`
   * keeps the panic), so no SDK that could reach it is written.
   */
  private listSurfaceShapes(model: ISdkModel, surface: GoSurface): IUnwritableShape[] {
    const isIndicesOnV2 =
      surface === GoSurface.v2 && model.querySettings.arrayFormat === ArrayFormat.indices;
    const description = 'the indices query array format on v2, whose runtime encoder panics';
    return [
      ...(model.goTarget === null
        ? []
        : this.parts.surfaceSelectionService.listUnwrittenSelectionShapes(model.goTarget)),
      ...(isIndicesOnV2
        ? [toGoNotYetWrittenShape(description, null, 'query_settings.array_format')]
        : []),
    ];
  }

  /** The client's methods, options, security and first environment. */
  private listClientShapes(model: ISdkModel, surface: GoSurface): IUnwritableShape[] {
    const { client } = model;
    const [firstEnvironment] = client.environments;
    const namingContext = { casing: model.casing, surface };
    return [
      ...listWrittenMethods(client.methods).map((method) =>
        toGoNotYetWrittenShape(`client method ${method.name}`, method.specPointer, null),
      ),
      ...client.options
        .filter(({ name }) =>
          isGoOptionNameTaken(this.parts.goNamingService.toExportedName(name, namingContext)),
        )
        .map(({ name }) =>
          toGoNotYetWrittenShape(
            `client option ${name}, whose name the runtime's RequestConfig or option package already takes`,
            null,
            `client_settings.opts.${name}`,
          ),
        ),
      ...client.options
        .filter(({ type }) => type !== PrimitiveKind.string)
        .map(({ name }) =>
          toGoNotYetWrittenShape(
            `client option ${name} of a non-string type`,
            null,
            'client_settings.opts',
          ),
        ),
      ...this.parts.goNamingService
        .listClientFunctionNameCollisions(client, namingContext)
        .map(({ description, configKeyPath }) =>
          toGoNotYetWrittenShape(description, null, configKeyPath),
        ),
      ...this.parts.goSecuritySchemeShapeService.listSchemeShapes(model),
      ...listClientBehaviourRefusals(client),
      ...(firstEnvironment === undefined || firstEnvironment.baseUrl.includes('{')
        ? [
            toGoNotYetWrittenShape(
              'a client without a fixed first environment',
              null,
              'environments',
            ),
          ]
        : []),
    ];
  }

  /**
   * A resource's parts beyond its own methods, and methods that take one Go name, such as
   * `retrieve` and `get`, both `Get`: Go cannot declare both, and how Stainless names them apart is
   * UNCONFIRMED, so the pair is refused on both surfaces. Sub-resources are written, each a nested
   * service (H:instance.go:31-50@8dd4897; L:card.go:34-49@008aeaf); a `standalone_api`
   * sub-resource, whose types drop its ancestors' names, is refused, as no Go pin shows one.
   */
  private listResourceShapes(
    resource: IGoWrittenResource,
    namingContext: IGoNamingContext,
  ): IUnwritableShape[] {
    const configKeyPath = `resources.${resource.resourcePath.join('.subresources.')}`;
    const parts = [
      ...this.parts.goNamingService
        .listMethodNameCollisions(listWrittenMethods(resource.methods), namingContext)
        .map(({ goName, methodNames }) => ({
          isPresent: true,
          what: `methods ${methodNames.join(' and ')}, both written as ${goName}`,
        })),
      {
        isPresent: resource.isStandaloneApi && resource.resourcePath.length > 1,
        what: 'a standalone API sub-resource',
      },
      { isPresent: resource.isCustom, what: 'a custom resource' },
    ];
    return [
      ...parts
        .filter(({ isPresent }) => isPresent)
        .map(({ what }) =>
          toGoNotYetWrittenShape(
            `resource ${resource.resourcePath.join('.')}: ${what}`,
            null,
            configKeyPath,
          ),
        ),
      ...listWebhookRefusals(resource),
    ];
  }

  /**
   * One method's verb, pagination, response and parameters; a paged method's response is its
   * page's, and a stream no param switches on has no response of its own, only its events
   * (`GoStreamingMethodService`, which refuses its stream's shapes).
   */
  private listMethodShapes(
    resource: IGoWrittenResource,
    method: IMethodModel,
    typeContext: IGoTypeContext,
  ): IUnwritableShape[] {
    const subject = `method ${resource.resourcePath.join('.')}.${method.name}`;
    const { surface } = typeContext.namingContext;
    const hasResultType =
      isStreamOnly(method) || this.toMethodResultType(method, typeContext) !== undefined;
    const problems = [
      ...(writtenHttpMethods.has(method.httpMethod) ? [] : [`the ${method.httpMethod} verb`]),
      ...this.parts.paginationSchemeService.listUnwrittenMethodParts(method, typeContext),
      ...listUnwrittenContentParts(method, surface, hasResultType),
      ...this.listUnwrittenParameters(resource, withoutRawBody(method, surface), typeContext),
    ];
    return problems.map((problem) =>
      toGoNotYetWrittenShape(
        `${subject}: ${problem}`,
        method.specPointer,
        null,
        this.parts.goModelShapeFinder.resolveTypeOwner(
          listProblemParameterTypes(method, problem),
          typeContext,
        ),
      ),
    );
  }

  /** A method's result type by the surface's rule: v1 through `V1TypeService`. */
  private toMethodResultType(
    method: IMethodModel,
    typeContext: IGoTypeContext,
  ): string | null | undefined {
    return typeContext.namingContext.surface === GoSurface.v1
      ? this.parts.v1TypeService.toMethodResultType(method, typeContext)
      : this.parts.responseTypeService.toMethodResultType(method, typeContext);
  }

  /**
   * The parameters a method's surface does not write: on v2 `ParamTypeService`'s rule (task 449),
   * on v1 a positional string path argument or a JSON body field of a type v1 writes.
   */
  private listUnwrittenParameters(
    resource: IGoWrittenResource,
    method: IMethodModel,
    typeContext: IGoTypeContext,
  ): string[] {
    const paramsTypeName = this.parts.goNamingService.toParamsTypeName(
      resource.resourcePath,
      method.name,
      typeContext.namingContext,
    );
    if (typeContext.namingContext.surface === GoSurface.v2) {
      return this.parts.paramTypeService.listUnwrittenMethodParams(
        method,
        paramsTypeName,
        typeContext,
      );
    }
    return method.parameters
      .filter((parameter) => !isParameterFilledBySdk(parameter))
      .filter(({ excludedTargets }) => !excludedTargets.includes(goTarget))
      .filter(
        (parameter) => !this.isWrittenV1Parameter(method, parameter, paramsTypeName, typeContext),
      )
      .map(({ wireName, location }) => `${location} parameter ${wireName}`);
  }

  /** Whether v1 writes a parameter: a positional string path argument, or a JSON body field. */
  private isWrittenV1Parameter(
    method: IMethodModel,
    parameter: IParameterModel,
    paramsTypeName: string,
    typeContext: IGoTypeContext,
  ): boolean {
    if (parameter.isClientManaged) {
      return false;
    }
    if (parameter.location === ParameterLocation.path) {
      return (
        parameter.isPositional &&
        this.parts.goTypeService.toParamsFieldType(parameter.type, true) === 'string'
      );
    }
    if (parameter.location === ParameterLocation.query) {
      const { v1TypeService } = this.parts;
      return v1TypeService.isWrittenQueryField(method, parameter, paramsTypeName, typeContext);
    }
    return (
      parameter.location === ParameterLocation.body &&
      method.requestEncoding === RequestEncoding.json &&
      !parameter.isPositional &&
      this.parts.v1TypeService.toParamsFieldType(
        parameter.type,
        paramsTypeName,
        parameter.name,
        typeContext,
      ) !== null
    );
  }
}
