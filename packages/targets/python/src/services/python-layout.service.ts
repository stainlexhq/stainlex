import {
  type ICasingModel,
  type IMethodModel,
  type IModelDefinition,
  type IParameterModel,
  isParameterFilledBySdk,
  isParamsField,
  ModelWireUse,
  ParameterLocation,
  type IResourceModel,
  type ISdkModel,
  sharedResourceName,
  TypeReferenceKind,
} from '@stainlex/sdk-model';
import { type IWrittenResource, UnwritableSdkModelException } from '@stainlex/writer-kit';

import { renameClashingPathAndBodyNames } from '../constants/clashing-parameter-names.constant.js';
import { isWrittenHeaderParameter } from '../constants/header-parameters.constant.js';
import { toPythonName } from '../constants/python-identifier.constant.js';
import { isKeywordArrayBody } from '../constants/whole-body.constant.js';
import { pythonClientRefusalRows } from '../constants/python-client-refusal-rows.constant.js';
import { pythonTarget } from '../constants/python-target.constant.js';
import { sharedParamsDirectory } from '../constants/shared-params-directory.constant.js';
import {
  isWebhookResource,
  listWrittenWebhookMethods,
} from '../constants/webhook-method.constant.js';
import type { IPythonImport } from '../interfaces/i-python-import.js';
import type { IPythonResourceLocation } from '../interfaces/i-python-resource-location.js';
import type { PythonNamingService } from './python-naming.service.js';

/**
 * Says what the Python skeleton writes and where: the package, the resources, their methods and the
 * models.
 *
 * @remarks
 * The layout is the observed one (`wiki/03-stainless-reference/python-output-observed-v1.md`,
 * topic 1): `src/<package_name>/`, one module per resource under `resources/` (a package for one
 * with sub-resources), one snake_case module per model under `types/` (a package per sub-resource
 * whose types are not in `types/` itself). A resource class carries the `Resource` suffix of the stock output
 * (`I resources/embeddings.py:27@12b6674`, same in O; part 2, topic 6).
 */
export class PythonLayoutService {
  /**
   * @param pythonNamingService - names a resource's class.
   */
  constructor(private readonly pythonNamingService: PythonNamingService) {}

  /**
   * The import package: `targets.python.package_name`.
   *
   * @param model - the SDK model.
   * @returns the package name.
   * @throws UnwritableSdkModelException, as an internal guard: the scope check refuses a model
   *   without one first.
   */
  requirePackageName(model: ISdkModel): string {
    const packageName = model.pythonTarget?.packageName;
    if (packageName === undefined) {
      throw new UnwritableSdkModelException(
        pythonTarget,
        'the package',
        'targets.python.package_name is not set',
        pythonClientRefusalRows.packageNameNotSet,
      );
    }
    return packageName;
  }

  /**
   * Lists the resources the skeleton writes, with where each goes.
   *
   * @remarks
   * - A resource with written sub-resources is a package, `resources/<name>/`, whose `<name>.py`
   *   holds its classes beside one module per sub-resource (`I resources/classifications/
   *   classifications.py`, `universal.py@12b6674`; `A resources/messages/messages.py`,
   *   `batches.py@40155da`).
   * - A resource with sub-resources but nothing to write in its whole tree is not written: I's
   *   `ilgs` and its `v1`, which only declare models, have no resource module and no client property
   *   (`I _client.py:34@12b6674`). A nested resource is written only when its tree has something to
   *   write; a top-level resource without sub-resources is written as before.
   *
   * @param model - the SDK model.
   * @returns the resources not excluded from Python and not webhooks resources, depth first, each
   *   before its sub-resources, in config order.
   */
  listWrittenResources(model: ISdkModel): IPythonResourceLocation[] {
    const packageName = this.requirePackageName(model);
    const topLevel = model.resources.filter(
      (resource) =>
        !resource.excludedTargets.includes(pythonTarget) &&
        !isWebhookResource(resource) &&
        (resource.subresources.length === 0 || this.hasWrittenMember(resource)),
    );
    return this.locateResources(topLevel, [], packageName, model.casing).flatMap((location) =>
      this.flattenLocation(location),
    );
  }

  /**
   * Lists the top-level webhooks resources (F17): those with a written webhook-unwrap method and no
   * written HTTP method, which have a module of their own and no raw or streaming wrapper classes
   * (`L _client.py:84,430-433@a345491`).
   *
   * @param model - the SDK model.
   * @returns the webhooks resources not excluded from Python, in config order.
   */
  listWebhookResources(model: ISdkModel): IWrittenResource[] {
    const packageName = this.requirePackageName(model);
    return model.resources
      .filter(
        (resource) =>
          !resource.excludedTargets.includes(pythonTarget) && isWebhookResource(resource),
      )
      .map((resource) => ({
        resource,
        names: [resource.name],
        className: this.toResourceClassName(resource.name, model.casing),
        propertyPath: [resource.name],
        filePath: `src/${packageName}/resources/${resource.name}.py`,
      }));
  }

  /**
   * Locates resources and, recursively, the sub-resources that have something to write. `names`
   * stays the config names (`IWrittenResource`); the client properties and the module and file paths
   * take each segment's Python name (`toPythonName`), as O writes `trip-details` as
   * `resources/trip_details.py` and `client.trip_details` (`O _client.py:299-300@b90fe1f`, task
   * 476). A sub-resource segment is cased by the same rule, which no pinned SDK shows on a
   * sub-resource (UNCONFIRMED).
   */
  private locateResources(
    resources: readonly IResourceModel[],
    parentNames: readonly string[],
    packageName: string,
    casing: ICasingModel,
  ): IPythonResourceLocation[] {
    return resources.map((resource) => {
      const names = [...parentNames, resource.name];
      const subresources = this.locateResources(
        resource.subresources.filter(
          (subresource) =>
            !subresource.excludedTargets.includes(pythonTarget) &&
            this.hasWrittenMember(subresource),
        ),
        names,
        packageName,
        casing,
      );
      const propertyPath = names.map(toPythonName);
      const modulePath = [
        'resources',
        ...propertyPath,
        ...(subresources.length > 0 ? propertyPath.slice(-1) : []),
      ];
      return {
        resource,
        names,
        className: this.toResourceClassName(resource.name, casing),
        propertyPath,
        filePath: `src/${packageName}/${modulePath.join('/')}.py`,
        modulePath,
        typesDirectory: this.toTypesDirectory(names, resource.isStandaloneApi),
        subresources,
      };
    });
  }

  /** A location, then its sub-resources' locations, depth first. */
  private flattenLocation(location: IPythonResourceLocation): IPythonResourceLocation[] {
    return [location, ...location.subresources.flatMap((child) => this.flattenLocation(child))];
  }

  /**
   * Whether a resource's tree has anything to write: an HTTP, webhook-unwrap or WebSocket method
   * Python does not exclude, on it or on a sub-resource it does not exclude. The webhook-unwrap and
   * WebSocket methods count so a nested one is refused rather than dropped.
   */
  private hasWrittenMember(resource: IResourceModel): boolean {
    const { webSocketMethod } = resource;
    return (
      this.listWrittenMethods(resource.methods).length > 0 ||
      listWrittenWebhookMethods(resource).length > 0 ||
      (webSocketMethod !== null && !webSocketMethod.excludedTargets.includes(pythonTarget)) ||
      resource.subresources.some(
        (subresource) =>
          !subresource.excludedTargets.includes(pythonTarget) && this.hasWrittenMember(subresource),
      )
    );
  }

  /**
   * Names the `types/` package of a resource's types.
   *
   * @remarks
   * A top-level resource's types are in `types/` itself (`I types/embedding_response.py@12b6674`).
   * A sub-resource's are in a package named by its path: the whole path when it sets
   * `standalone_api: true` (`I types/classifications/universal/universal_classification_response.py`,
   * `types/ilgs/v1/document.py@12b6674`, every I sub-resource being standalone), and the path
   * without its own name otherwise (`A types/messages/message_batch.py`,
   * `types/beta/file_metadata.py@40155da`, no A sub-resource being standalone). Keying the
   * difference on `standalone_api` is UNCONFIRMED, since no pinned SDK has both kinds; the resource
   * package's `__init__.py` is keyed on it the same way (`ResourceFileService`, F22 notes).
   *
   * Each segment is the name's Python name (`toPythonName`), as the resource modules are named.
   *
   * @param names - the resource's config names from the top.
   * @param isStandaloneApi - whether the resource sets `standalone_api: true`.
   * @returns the package, as segments from the package root.
   */
  private toTypesDirectory(names: readonly string[], isStandaloneApi: boolean): string[] {
    if (names.length === 1) {
      return ['types'];
    }
    return ['types', ...(isStandaloneApi ? names : names.slice(0, -1)).map(toPythonName)];
  }

  /**
   * Lists the methods the skeleton writes.
   *
   * @param methods - a resource's methods.
   * @returns those not excluded from Python, in order.
   */
  listWrittenMethods(methods: readonly IMethodModel[]): IMethodModel[] {
    return methods.filter((method) => !method.excludedTargets.includes(pythonTarget));
  }

  /**
   * Lists the parameters a method's signature takes, each under the name its argument is written
   * as: a path or query parameter takes its Python name (`toPythonName`), as O writes `agencyID` as
   * `agency_id` and `latSpan` as `lat_span` (`O resources/agency.py:45`,
   * `resources/stops_for_location.py:48@b90fe1f`, task 476); a body field takes its Python name too,
   * sent under its wire name through the params type's `PropertyInfo(alias=...)` as O's query is
   * (task 520-P-init: no pinned SDK shows a renamed body field, so this composition is UNCONFIRMED).
   * A path parameter and a body field of one Python name are both renamed, `path_<name>` and
   * `body_<name>` (`renameClashingPathAndBodyNames`, task 1323). A header takes its Python name too, unless
   * `x-stainless-param` renames it, and is sent under its wire name (UNCONFIRMED, U-51). A cookie keeps
   * its name.
   * An array body sent whole that the SDK model keeps positional is a keyword argument
   * (`isKeywordArrayBody`, task 1435, UNCONFIRMED, U-53).
   * This is the one place a parameter's Python name is
   * given: the method, its refusals, the generated tests and the conformance driver all read it.
   * A header the client sends on every request (`IParameterModel.isClientManaged`) is left out, as
   * A leaves out `anthropic-version`, which its client sends (`A resources/models.py:44-55`,
   * `_client.py:180@40155da`; M5a task 478), unless the SDK fills it as a constant, which the method
   * itself would send and the writer refuses.
   *
   * @param method - a method.
   * @returns the parameters not excluded from Python, in order, each named as written.
   */
  listWrittenParameters(method: IMethodModel): IParameterModel[] {
    const cased = method.parameters
      .filter(({ excludedTargets }) => !excludedTargets.includes(pythonTarget))
      .filter((parameter) => !parameter.isClientManaged || isParameterFilledBySdk(parameter))
      .map((parameter) => {
        const isCasedLocation =
          parameter.location === ParameterLocation.path ||
          parameter.location === ParameterLocation.query ||
          parameter.location === ParameterLocation.body ||
          (parameter.location === ParameterLocation.header &&
            parameter.name === parameter.wireName);
        const written = isKeywordArrayBody(method, parameter)
          ? { ...parameter, isPositional: false }
          : parameter;
        return isCasedLocation ? { ...written, name: toPythonName(written.name) } : written;
      });
    return renameClashingPathAndBodyNames(cased);
  }

  /**
   * Finds the params type a method's Python writes a module for: its `paramsTypeName`, unless it has
   * params fields and every one is a header the method merges into `extra_headers` itself
   * (`isWrittenHeaderParameter`; a plain string one is UNCONFIRMED, U-51). A writes no params module then (no `model_retrieve_params.py` or
   * `file_download_params.py` beside `A types/model_list_params.py@40155da`; `A api.md:244,541`
   * link none; task 478 review I1). A keyword path parameter counts with them: A writes no params
   * module for `retrieve(version, *, skill_id, betas)` (`A types/beta/skills/@40155da` has none;
   * `A api.md:581`; M7 parity round 1).
   *
   * @param method - a method.
   * @param modelsByName - the written models, which a header list's item is looked up in.
   * @returns the params type name, or `null` when the method has no params module.
   */
  findParamsTypeName(
    method: IMethodModel,
    modelsByName: ReadonlyMap<string, IModelDefinition>,
  ): string | null {
    const fields = method.parameters.filter(
      (parameter) => isParamsField(parameter) && !parameter.excludedTargets.includes(pythonTarget),
    );
    const isUnsent = (field: IParameterModel): boolean =>
      isWrittenHeaderParameter(field, modelsByName) || field.location === ParameterLocation.path;
    return fields.length > 0 && fields.every(isUnsent) ? null : method.paramsTypeName;
  }

  /**
   * Maps the declared models the skeleton writes by name.
   *
   * @param model - the SDK model.
   * @returns the models not excluded from Python, by name, in model order.
   */
  mapWrittenModels(model: ISdkModel): ReadonlyMap<string, IModelDefinition> {
    return new Map(
      this.listWrittenModels(model).map((definition) => [definition.name, definition]),
    );
  }

  /**
   * Lists the declared models the skeleton writes.
   *
   * @param model - the SDK model.
   * @returns the models not excluded from Python, in model order.
   */
  listWrittenModels(model: ISdkModel): IModelDefinition[] {
    return model.models.filter((definition) => !definition.excludedTargets.includes(pythonTarget));
  }

  /**
   * Names the module a declared model is written in: `types/<snake_case>`, or
   * `types/shared/<snake_case>` for a model of `$shared` (`O types/shared/references.py@b90fe1f`;
   * python-output-observed-v1.md, topic 1), or the `types/` package of the sub-resource that declares
   * it (`toTypesDirectory`).
   *
   * @param definition - the model.
   * @param casing - the SDK model's casing, which names the module (`PythonNamingService.toModuleName`).
   * @returns the module's dotted path from the package root, as segments.
   */
  toModelModulePath(definition: IModelDefinition, casing: ICasingModel): string[] {
    const moduleName = this.pythonNamingService.toModuleName(definition.name, casing);
    const { resourcePath, isStandaloneApi } = definition;
    return resourcePath[0] === sharedResourceName
      ? ['types', 'shared', moduleName]
      : [...this.toTypesDirectory(resourcePath, isStandaloneApi), moduleName];
  }

  /**
   * Says whether a declared model is written with a params twin: a model requests use, except a
   * closed enum responses use too. A writes such an enum once, as a `Literal` alias with no `_param`
   * module, and a params module imports the alias itself
   * (`A types/web_search_tool_result_error_code.py:7`,
   * `types/web_search_tool_request_error_param.py:7,13@40155da`), while an open enum keeps its twin
   * (`A types/model_param.py:10@40155da`).
   *
   * @remarks
   * A closed enum only requests use keeps its twin: no pinned SDK shows one (UNCONFIRMED).
   *
   * @param definition - the model.
   * @returns `true` when its params twin is written.
   */
  hasParamTwin(definition: IModelDefinition): boolean {
    const isClosedEnum = definition.nonObjectType?.kind === TypeReferenceKind.enum;
    return (
      definition.wireUse === ModelWireUse.request ||
      (definition.wireUse === ModelWireUse.both && !isClosedEnum)
    );
  }

  /**
   * Names the module a declared model's params twin is written in: the model's module and `_param`
   * (`A types/text_block_param.py@40155da`, beside `types/text_block.py`), or, for a `$shared` model,
   * its module's name in `types/shared_params/` (`NP types/shared_params/condition.py:11`, beside
   * `types/shared/condition.py:11@bed392ec`, knock-python; task 1327).
   *
   * @param definition - the model.
   * @param casing - the SDK model's casing, which names the module.
   * @returns the module's dotted path from the package root, as segments.
   */
  toParamTwinModulePath(definition: IModelDefinition, casing: ICasingModel): string[] {
    const modulePath = this.toModelModulePath(definition, casing);
    const moduleName = modulePath.at(-1) ?? '';
    return this.isSharedModel(definition)
      ? [...sharedParamsDirectory, moduleName]
      : [...modulePath.slice(0, -1), `${moduleName}_param`];
  }

  /**
   * Names a declared model's params twin: the model's name and `Param`
   * (`PythonNamingService.toParamTypeName`), or, for a `$shared` model, the model's own name, as NP
   * names `Condition` in both `types/shared/` and `types/shared_params/`
   * (`NP types/shared_params/condition.py:11`, `types/shared/condition.py:11@bed392ec`; task 1327).
   *
   * @param definition - the model.
   * @returns the twin's name.
   */
  toParamTwinTypeName(definition: IModelDefinition): string {
    return this.isSharedModel(definition)
      ? definition.name
      : this.pythonNamingService.toParamTypeName(definition.name);
  }

  /** Whether a declared model is one of `$shared`. */
  private isSharedModel(definition: IModelDefinition): boolean {
    return definition.resourcePath[0] === sharedResourceName;
  }

  /**
   * Names the module a method's params type is written in: `<types package>/<snake_case of the
   * type>` (`O types/arrival_and_departure_retrieve_params.py@b90fe1f`,
   * `I types/classifications/universal/universal_create_params.py@12b6674`).
   *
   * @param typesDirectory - the `types/` package of the method's resource.
   * @param paramsTypeName - the method's params type name, such as `CardListParams`.
   * @param casing - the SDK model's casing, which names the module.
   * @returns the module's dotted path from the package root, as segments.
   */
  toMethodParamsModulePath(
    typesDirectory: readonly string[],
    paramsTypeName: string,
    casing: ICasingModel,
  ): string[] {
    return [...typesDirectory, this.pythonNamingService.toModuleName(paramsTypeName, casing)];
  }

  /**
   * Names the module a method's response alias is written in: `<types package>/<snake_case of the
   * alias>` (`H types/workspace_search_response.py@9be4f05`, task 436).
   *
   * @param typesDirectory - the `types/` package of the method's resource.
   * @param responseTypeName - the method's inferred response type name, such as `CardListResponse`.
   * @param casing - the SDK model's casing, which names the module.
   * @returns the module's dotted path from the package root, as segments.
   */
  toMethodResponseModulePath(
    typesDirectory: readonly string[],
    responseTypeName: string,
    casing: ICasingModel,
  ): string[] {
    return [...typesDirectory, this.pythonNamingService.toModuleName(responseTypeName, casing)];
  }

  /**
   * Imports a package module by its name from its package, as a resource module imports its
   * methods' params modules (`from ...types.classifications.universal import universal_create_params`,
   * `I resources/classifications/universal.py:21@12b6674`).
   *
   * @param modulePath - the module's dotted path from the package root, as segments.
   * @returns the import.
   */
  toModuleImport(modulePath: readonly string[]): IPythonImport {
    return {
      module: modulePath.slice(0, -1).join('.'),
      name: modulePath.at(-1) ?? '',
      isPackageModule: true,
    };
  }

  /**
   * Names the file of a package module.
   *
   * @param model - the SDK model.
   * @param modulePath - the module's dotted path from the package root, as segments.
   * @returns `src/<package_name>/<segments>.py`.
   */
  toModuleFilePath(model: ISdkModel, modulePath: readonly string[]): string {
    return `src/${this.requirePackageName(model)}/${modulePath.join('/')}.py`;
  }

  /**
   * Names a resource's class: its PascalCase name and `Resource`.
   *
   * @param resourceName - the resource's snake_case config name.
   * @param casing - the SDK model's casing.
   * @returns the class name, such as `CardsResource`.
   */
  toResourceClassName(resourceName: string, casing: ICasingModel): string {
    return this.pythonNamingService.toResourceClassName(resourceName, casing);
  }
}
