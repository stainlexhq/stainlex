import {
  type IMethodModel,
  type IParameterModel,
  type ISdkModel,
  isParameterFilledBySdk,
  ParameterLocation,
  PrimitiveKind,
  RequestEncoding,
} from '@stainlex/sdk-model';
import {
  type IShapeRefusal,
  type ITargetInspection,
  type IUnwritableShape,
  toRowShape,
} from '@stainlex/writer-kit';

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
import {
  goClientRefusalRows as clientRows,
  toConfigShape,
} from '../constants/go-client-refusal-rows.constant.js';
import { goMethodRefusalRows as methodRows } from '../constants/go-method-refusal-rows.constant.js';
import { listWebhookRefusals } from '../constants/go-webhook-refusal.constant.js';
import {
  isBodyFieldParameter,
  listProblemParameterTypes,
  listWrittenMethods,
  listWrittenResources,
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
 *   twice (`NameCollisionService`; v1's narrower check from task 464). Each is built from its refusal
 *   registry row (`toRowShape`, task 1312).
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
      ...this.parts.surfaceSelectionService.listUnwrittenSurfaceShapes(model, surface),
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
        : [
            ...this.parts.nameCollisionService.listV1Collisions(typeContext),
            ...this.parts.v1PaginationSchemeService.listCollisions(typeContext),
          ]
      ).map((description) =>
        toRowShape(clientRows.nameCollision, {
          description,
          specPointer: null,
          configKeyPath: null,
        }),
      ),
    ];
  }

  /**
   * The package name and the module path, which the config must give or the production repository
   * derive (F23), and a client name that is no exported Go identifier (`goClientNamePattern`).
   */
  private listPackageShapes(model: ISdkModel): IUnwritableShape[] {
    const modulePathShape = this.parts.modulePathService.findModulePathShape(model.goTarget);
    const clientName = resolveGoClientName(model.goTarget);
    const packageName = model.goTarget?.packageName;
    const isValidPackageName =
      packageName !== undefined &&
      goPackageNamePattern.test(packageName) &&
      !goKeywords.includes(packageName);
    return [
      ...(isValidPackageName
        ? []
        : [toConfigShape(clientRows.packageName, 'targets.go.package_name')]),
      ...(modulePathShape === null ? [] : [modulePathShape]),
      ...(goClientNamePattern.test(clientName)
        ? []
        : [
            toConfigShape(
              clientRows.clientName,
              'targets.go.options.client_name',
              `client name ${clientName}, which is no exported Go identifier`,
            ),
          ]),
    ];
  }

  /** The client's methods, options, security and first environment. */
  private listClientShapes(model: ISdkModel, surface: GoSurface): IUnwritableShape[] {
    const { client } = model;
    const [firstEnvironment] = client.environments;
    const namingContext = { casing: model.casing, surface };
    return [
      ...listWrittenMethods(client.methods).map((method) =>
        toRowShape(clientRows.clientMethod, {
          description: `client method ${method.name}`,
          specPointer: method.specPointer,
          configKeyPath: null,
          subject: method.name,
        }),
      ),
      ...client.options
        .filter(({ name }) =>
          isGoOptionNameTaken(this.parts.goNamingService.toExportedName(name, namingContext)),
        )
        .map(({ name }) =>
          toConfigShape(
            clientRows.optionNameTaken,
            `client_settings.opts.${name}`,
            `client option ${name}, whose name the runtime's RequestConfig or option package already takes`,
            name,
          ),
        ),
      ...client.options
        .filter(({ type }) => type !== PrimitiveKind.string)
        .map(({ name }) =>
          toConfigShape(
            clientRows.optionNotString,
            'client_settings.opts',
            `client option ${name} of a non-string type`,
            name,
          ),
        ),
      ...this.parts.goNamingService
        .listClientFunctionNameCollisions(client, namingContext)
        .map(({ description, configKeyPath }) =>
          toRowShape(clientRows.clientFunctionName, {
            description,
            specPointer: null,
            configKeyPath,
          }),
        ),
      ...this.parts.goSecuritySchemeShapeService.listSchemeShapes(model),
      ...listClientBehaviourRefusals(client),
      ...(firstEnvironment === undefined || firstEnvironment.baseUrl.includes('{')
        ? [toConfigShape(clientRows.environment, 'environments')]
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
          row: clientRows.methodNameCollision,
          what: `methods ${methodNames.join(' and ')}, both written as ${goName}`,
        })),
      {
        isPresent: resource.isStandaloneApi && resource.resourcePath.length > 1,
        row: clientRows.standaloneSubresource,
        what: 'a standalone API sub-resource',
      },
      { isPresent: resource.isCustom, row: clientRows.customResource, what: 'a custom resource' },
    ];
    const name = resource.resourcePath.join('.');
    return [
      ...parts
        .filter(({ isPresent }) => isPresent)
        .map(({ row, what }) =>
          toConfigShape(row, configKeyPath, `resource ${name}: ${what}`, name),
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
    const memberPath = `${resource.resourcePath.join('.')}.${method.name}`;
    const { surface } = typeContext.namingContext;
    const hasResultType =
      isStreamOnly(method) || this.toMethodResultType(method, typeContext) !== undefined;
    const refusals: IShapeRefusal[] = [
      ...(writtenHttpMethods.has(method.httpMethod)
        ? []
        : [{ row: methodRows.httpVerb, reason: `the ${method.httpMethod} verb` }]),
      ...this.parts.paginationSchemeService.listUnwrittenMethodParts(method, typeContext),
      ...listUnwrittenContentParts(method, surface, hasResultType),
      ...this.listUnwrittenParameters(resource, withoutRawBody(method), typeContext),
      ...this.parts.goTypeService.goComposedBodyService.listRefusals(method, typeContext),
    ];
    return refusals.map(({ row, reason = row.reason, userDetail }) =>
      toRowShape(
        this.parts.goModelShapeFinder.resolveTypeRow(
          row,
          listProblemParameterTypes(method, reason),
          typeContext,
        ),
        {
          description: `method ${memberPath}: ${reason}`,
          specPointer: method.specPointer,
          configKeyPath: null,
          subject: memberPath,
          userDetail,
        },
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
   * on v1 a positional path argument (`GoTypeService.toPathArgumentType`) or a JSON body field of
   * a type v1 writes.
   */
  private listUnwrittenParameters(
    resource: IGoWrittenResource,
    method: IMethodModel,
    typeContext: IGoTypeContext,
  ): IShapeRefusal[] {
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
      .map((parameter) =>
        this.parts.paramTypeService.paramHeaderService.toV1ParameterRefusal(parameter),
      );
  }

  /**
   * Whether v1 writes a parameter: a positional path argument, a query, header or JSON body field,
   * the list or map a body sends whole among them (`findWholeBody`, M18 tasks 1334 and 1425).
   */
  private isWrittenV1Parameter(
    method: IMethodModel,
    parameter: IParameterModel,
    paramsTypeName: string,
    typeContext: IGoTypeContext,
  ): boolean {
    if (parameter.location === ParameterLocation.path) {
      return (
        parameter.isPositional &&
        this.parts.goTypeService.toPathArgumentType(parameter.type, GoSurface.v1) !== null
      );
    }
    if (parameter.location === ParameterLocation.query) {
      const { v1TypeService } = this.parts;
      return v1TypeService.isWrittenQueryField(parameter, paramsTypeName, typeContext);
    }
    if (parameter.location === ParameterLocation.header) {
      return this.parts.paramTypeService.paramHeaderService.isWrittenV1Header(method, parameter);
    }
    return (
      isBodyFieldParameter(method, parameter) &&
      method.requestEncoding === RequestEncoding.json &&
      this.parts.v1TypeService.toParamsFieldType(
        parameter.type,
        paramsTypeName,
        parameter.name,
        typeContext,
      ) !== null
    );
  }
}
