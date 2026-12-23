import {
  type IClientModel,
  type IMethodModel,
  type ISdkModel,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import {
  type ITargetInspection,
  type ITargetWarning,
  type IUnwritableShape,
  UnwritableSdkModelException,
} from '@stainlex/writer-kit';

import { toSchemeSentOption } from '../constants/auth-scheme-shapes.constant.js';
import {
  isWritablePythonName,
  listPackageNameErrors,
} from '../constants/python-identifier.constant.js';
import { pythonClientRefusalRows as clientRows } from '../constants/python-client-refusal-rows.constant.js';
import { pythonMethodRefusalRows as methodRows } from '../constants/python-method-refusal-rows.constant.js';
import { findShadowingParameterError } from '../constants/request-options.constant.js';
import { sortsSchemaProperties } from '../constants/schema-property-order.constant.js';
import { listWebhookKeyOptionNames } from '../constants/webhook-method.constant.js';
import {
  methodScopeRules,
  optionScopeRules,
  resourceClassNameScope,
  resourceMemberScopeRules,
  resourceScopeRules,
  subresourceNameScope,
  subresourceScopeRules,
  toClientNameScope,
  toNameClashRefusal,
  toNotYetWrittenShape,
  toRefusedShapes,
  webhookKeyOptionScopeRules,
} from '../constants/unwritable-shape-rules.constant.js';
import type { IMethodInspection } from '../interfaces/i-method-inspection.js';
import type { IMethodScopeContext } from '../interfaces/i-method-scope-context.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import type { IPythonScopeParts } from '../interfaces/i-python-scope-parts.js';
import type { IScopeRule } from '../interfaces/i-scope-rule.js';
import type { IShapeSubject } from '../interfaces/i-shape-subject.js';
import type { IClientSettingRefusalCheck } from '../interfaces/i-client-setting-refusal-check.js';

/**
 * Finds every shape of the SDK model the Python writer does not write (M5a task 417, replacing the
 * walking skeleton's scope check of M4 task 325), so each is reported as `Unsupported/NotYetWritten`
 * and the target is not built rather than written without it (P1, design §3C), and raises the
 * catalogued `Python/*` codes whose trigger the diagnostics catalogue documents.
 *
 * @remarks
 * - The writer writes a client behind one or more environments and its credentials (bearer, basic,
 *   API keys in a header or the query, OAuth2 client credentials; task 414), its other string
 *   options, default headers and the options sent in a header (task 435), top-level resources of
 *   the methods `ResourceMethodService` writes (paginated ones included, task 434: a method whose
 *   scheme is refused is refused through its scheme alone), the pagination schemes
 *   `PaginationSchemeService` reads, the webhooks `WebhookScopeService` admits (task 416), and declared models. Everything else
 *   is refused here, one shape per subject and reason, with the kind `notYetWritten`. The checks are
 *   allow-lists: a field the writer does not know of is refused through the subject that holds it,
 *   never passed over. A writer service's refusal keeps that service's own reason, so what is
 *   refused is exactly what the writer would throw on.
 * - The owner is F22 (M5) for a shape M5a still has to write, and phase 3 for what design §5
 *   re-owns (the webhook and WebSocket shapes, `WebhookScopeService`).
 * - `Python/NameNotAllowed` (Note) for a model named `False`, `None` or `True`, refused beside it
 *   because its renaming rule is UNCONFIRMED; `Python/RequestParamShadowsDefault` (Error) for a
 *   parameter named after a request option, refused beside it by `ResourceMethodPartsService`
 *   because the renaming rule is UNCONFIRMED; `Python/PackageNameNotAllowed` (Error) for a package
 *   name that is no snake_case identifier, refused beside it (task 432-C); `Python/DuplicateDeclaration`
 *   (Warning) for a model whose module another type of its Python name takes, refused beside it by
 *   `PythonModelShapeFinder`, whose reason names the code (task 432-C). The other `Python/*` codes have no documented trigger and stay unraised.
 */
export class PythonUnwritableShapeFinder {
  /**
   * @param parts - the layout and naming, and the model, params and method writers it runs.
   */
  constructor(private readonly parts: IPythonScopeParts) {}

  /**
   * Inspects the SDK model in one pass.
   *
   * @param model - the SDK model.
   * @returns the refused shapes, the package first (alone, when it has none), then the client, the
   *   resources and their methods in config order, then the models; and the findings: the
   *   `Python/NameNotAllowed` Notes in model order, then the `Python/DuplicateDeclaration` Warnings in
   *   model order, then the `Python/RequestParamShadowsDefault` Errors in method order. A package
   *   shape comes with the `Python/PackageNameNotAllowed` Error alone, when the name is set but not
   *   one Python imports; nothing else is inspected without the package. No `Unsupported/BehaviourNotWritten` Warning is raised: the last behaviour the
   *   writer left out, the model and params docstrings, is written since task 432.
   */
  inspect(model: ISdkModel): ITargetInspection {
    const packageShapes = this.findPackageShapes(model);
    if (packageShapes.length > 0) {
      return { shapes: packageShapes, warnings: listPackageNameErrors(model.pythonTarget) };
    }
    return {
      shapes: [
        ...this.findClientShapes(model),
        ...this.parts.paginationSchemeService.findSchemeShapes(model),
        ...this.findResourceShapes(model),
        ...this.parts.pythonModelShapeFinder.findShapes(model),
      ],
      warnings: [
        ...this.parts.pythonModelShapeFinder.listNameNotes(model),
        ...this.parts.pythonModelShapeFinder.listDuplicateDeclarationWarnings(model),
        ...this.listShadowingParameterErrors(model),
        ...this.parts.paginationSchemeService.listHolderNameClashErrors(model),
      ],
    };
  }

  /** Refuses a missing package name, or one Python cannot import as it is. */
  private findPackageShapes(model: ISdkModel): IUnwritableShape[] {
    const packageName = model.pythonTarget?.packageName;
    if (packageName === undefined) {
      const subject = this.toConfigSubject('the package', 'targets.python');
      return [toNotYetWrittenShape(subject, { row: clientRows.packageNameNotSet })];
    }
    if (isWritablePythonName(packageName)) {
      return [];
    }
    const subject = this.toConfigSubject(
      `package ${packageName}`,
      'targets.python.package_name',
      packageName,
    );
    return [toNotYetWrittenShape(subject, { row: clientRows.nameNotIdentifier })];
  }

  /** Refuses the client settings, options and security schemes the writer does not write. */
  private findClientShapes(model: ISdkModel): IUnwritableShape[] {
    const { client } = model;
    const keyOptionNames = listWebhookKeyOptionNames(model);
    return [
      ...this.findClientSettingShapes(model, client),
      ...client.options.flatMap((option) =>
        this.applyRules(
          keyOptionNames.has(option.name) ? webhookKeyOptionScopeRules : optionScopeRules,
          toSchemeSentOption(option, client.securitySchemes),
          this.toConfigSubject(
            `client option ${option.name}`,
            `client_settings.opts.${option.name}`,
            option.name,
          ),
        ),
      ),
      ...this.parts.clientAuthService
        .findUnwritableSchemes(client)
        .map(({ subject, ...refusal }) => toNotYetWrittenShape(subject, refusal)),
    ];
  }

  /** Refuses the client-wide settings the writer does not write, each at its config key. */
  private findClientSettingShapes(model: ISdkModel, client: IClientModel): IUnwritableShape[] {
    const settingRules: readonly IClientSettingRefusalCheck[] = [
      {
        isRefused: client.environments.length === 0,
        row: clientRows.noEnvironment,
        configKeyPath: 'environments',
      },
      {
        isRefused: client.environments.some(({ baseUrl }) => baseUrl.includes('{')),
        row: clientRows.serverVariables,
        configKeyPath: 'environments',
      },
      {
        isRefused: this.parts.pythonLayoutService.listWrittenMethods(client.methods).length > 0,
        row: clientRows.clientMethods,
        configKeyPath: 'resources.$client',
      },
      {
        isRefused: model.packageConstants.length > 0,
        row: clientRows.packageConstants,
        configKeyPath: 'constants.package',
      },
    ];
    return settingRules
      .filter(({ isRefused }) => isRefused)
      .map(({ configKeyPath, ...refusal }) =>
        toNotYetWrittenShape(this.toConfigSubject('the client', configKeyPath), refusal),
      );
  }

  /** Refuses the resources and methods the writer does not write. */
  private findResourceShapes(model: ISdkModel): IUnwritableShape[] {
    const context: IMethodScopeContext = {
      modelsByName: this.parts.modelFileService.mapModelsByName(model),
      arrayFormat: model.multipartSettings.arrayFormat,
      isPerEndpointSecurity: model.client.isPerEndpointSecurity,
      hasIdempotencyHeader: model.client.idempotencyHeader !== null,
      casing: model.casing,
      streamingHandlers: model.streamingHandlers,
      sortsRequestFields: sortsSchemaProperties(model),
    };
    return [
      ...this.parts.webhookScopeService.findShapes(model),
      ...this.findHttpResourceShapes(model, context),
      ...this.findPythonNameClashShapes(model),
    ];
  }

  /**
   * Refuses each resource whose Python path an earlier resource already has: two siblings whose
   * names case to one Python name (`trip-details` beside `trip_details`, or a webhooks resource
   * beside an HTTP one) would share a module, a file and a client property, so one would be lost
   * (P1). No pinned SDK shows how Stainless tells them apart (task 476 fix round). Only siblings
   * are compared, so the sub-resources of a refused resource are not refused again. Each resource's
   * property name then takes the identifier-clash check (`toNameClashRefusal`): a top-level one on
   * the client (`toClientNameScope`), a sub-resource on its parent's resource class.
   */
  private findPythonNameClashShapes(model: ISdkModel): IUnwritableShape[] {
    const { pythonLayoutService } = this.parts;
    const locations = [
      ...pythonLayoutService.listWrittenResources(model),
      ...pythonLayoutService.listWebhookResources(model),
    ];
    const clientNameScope = toClientNameScope(model.client.options.map(({ name }) => name));
    return locations.flatMap(({ names, propertyPath }, index) => {
      const pythonPath = propertyPath.join('.');
      const parentPath = names.slice(0, -1).join('.');
      const earlier = locations
        .slice(0, index)
        .find(
          (candidate) =>
            candidate.propertyPath.join('.') === pythonPath &&
            candidate.names.slice(0, -1).join('.') === parentPath,
        );
      const subject = this.toConfigSubject(
        `resource ${names.join('.')}`,
        `resources.${names.join('.subresources.')}`,
        names.join('.'),
      );
      return toRefusedShapes(subject, [
        {
          isRefused: earlier !== undefined,
          row: clientRows.resourcePythonNameTaken,
          reason: `the Python name ${pythonPath} of resource ${earlier?.names.join('.') ?? ''}`,
        },
        toNameClashRefusal(
          propertyPath.at(-1) ?? '',
          names.length === 1 ? clientNameScope : subresourceNameScope,
        ),
      ]);
    });
  }

  /**
   * Refuses the HTTP resources' shapes and their methods', and a resource whose written methods
   * import one name from two modules (`TypesModuleService.findImportRefusal`), which writing its
   * module would throw on.
   */
  private findHttpResourceShapes(
    model: ISdkModel,
    context: IMethodScopeContext,
  ): IUnwritableShape[] {
    return this.parts.pythonLayoutService.listWrittenResources(model).flatMap((location) => {
      const { resource, names } = location;
      const subject = this.toConfigSubject(
        `resource ${names.join('.')}`,
        `resources.${names.join('.subresources.')}`,
        names.join('.'),
      );
      const methods = this.parts.pythonLayoutService
        .listWrittenMethods(resource.methods)
        .map((method) => this.inspectMethod(location, method, context));
      const importRefusal = this.parts.typesModuleService.findImportRefusal(
        methods.flatMap(({ imports }) => imports),
        location.modulePath.slice(0, -1),
      );
      return [
        ...this.applyRules(resourceScopeRules, resource, subject),
        ...(names.length > 1 ? this.applyRules(subresourceScopeRules, location, subject) : []),
        ...this.applyRules(resourceMemberScopeRules, location, subject),
        ...methods.flatMap(({ shapes }) => shapes),
        ...(importRefusal === null ? [] : [toNotYetWrittenShape(subject, importRefusal)]),
      ];
    });
  }

  /**
   * Refuses one method's shapes: its own rules, a response model the writer does not write, and, when
   * none of those refuses it, whatever writing the method and its params module throws on (task
   * 410), so what is refused is exactly what the writer would throw on; and lists what the written
   * method imports.
   */
  private inspectMethod(
    location: IPythonResourceLocation,
    method: IMethodModel,
    context: IMethodScopeContext,
  ): IMethodInspection {
    const name = [...location.names, method.name].join('.');
    const subject: IShapeSubject = {
      description: `method ${name}`,
      specPointer: method.specPointer,
      configKeyPath: null,
      name,
    };
    const { responseType } = method;
    const isResponseModelWritten =
      responseType?.kind !== TypeReferenceKind.model || context.modelsByName.has(responseType.name);
    const shapes = [
      ...this.applyRules(methodScopeRules, method, subject),
      ...toRefusedShapes(subject, [
        toNameClashRefusal(method.name, resourceClassNameScope),
        { isRefused: !isResponseModelWritten, row: methodRows.responseModelExcluded },
      ]),
    ];
    if (shapes.length > 0) {
      return { shapes, imports: [] };
    }
    return this.writeMethod(method, context, location, subject);
  }

  /**
   * Writes a method, sync, its params module and its response alias module (task 436), and says
   * why any cannot be written.
   *
   * @param location - the method's resource: the headers it sends on every request, and the
   *   `types/` package of its methods' types.
   * @param subject - the method, which a refusal is located at.
   * @returns the first refusal, with its registry row, or what the written method imports.
   */
  private writeMethod(
    method: IMethodModel,
    context: IMethodScopeContext,
    { resource, typesDirectory }: IPythonResourceLocation,
    subject: IShapeSubject,
  ): IMethodInspection {
    const { modelsByName, casing } = context;
    try {
      const { imports } = this.parts.resourceMethodService.renderMethod(method, {
        ...context,
        isAsync: false,
        resourceHeaders: resource.defaultHeaders,
        typesDirectory,
      });
      if (this.parts.pythonLayoutService.findParamsTypeName(method, modelsByName) !== null) {
        this.parts.paramsFileService.buildParamsModule(method, typesDirectory, context);
      }
      this.parts.modelFileService.buildResponseModule(method, typesDirectory, modelsByName, casing);
      return { shapes: [], imports };
    } catch (error) {
      if (error instanceof UnwritableSdkModelException && error.row !== undefined) {
        const refusal = { row: error.row, reason: error.reason };
        return { shapes: [toNotYetWrittenShape(subject, refusal)], imports: [] };
      }
      throw error;
    }
  }

  /**
   * Lists the `Python/RequestParamShadowsDefault` Errors of the written methods: one per method with
   * a parameter named after a request option (`findShadowingParameterError`), located at the parameter,
   * each beside its method's refusal.
   *
   * @param model - the SDK model.
   * @returns the Errors, in resource and method order.
   */
  private listShadowingParameterErrors(model: ISdkModel): ITargetWarning[] {
    const { pythonLayoutService } = this.parts;
    const hasIdempotencyHeader = model.client.idempotencyHeader !== null;
    return pythonLayoutService.listWrittenResources(model).flatMap(({ resource, names }) =>
      pythonLayoutService.listWrittenMethods(resource.methods).flatMap((method) => {
        const error = findShadowingParameterError(
          names.join('.'),
          method,
          pythonLayoutService.listWrittenParameters(method),
          hasIdempotencyHeader,
        );
        return error === null ? [] : [error];
      }),
    );
  }

  /**
   * Applies one subject's rules.
   *
   * @returns one shape per rule that refuses the subject, in rule order.
   */
  private applyRules<TSubject>(
    rules: ReadonlyArray<IScopeRule<TSubject>>,
    subject: TSubject,
    shapeSubject: IShapeSubject,
  ): IUnwritableShape[] {
    return rules
      .filter((rule) => rule.isRefused(subject))
      .map(({ row }) => toNotYetWrittenShape(shapeSubject, { row }));
  }

  /** A subject only the config makes, located at one key; `name` is the member it is, if one. */
  private toConfigSubject(
    description: string,
    configKeyPath: string,
    name?: string,
  ): IShapeSubject {
    return { description, specPointer: null, configKeyPath, name };
  }
}
