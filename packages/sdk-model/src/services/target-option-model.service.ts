import {
  type IGoOptionsConfig,
  type INpmPublishConfig,
  type IPypiPublishConfig,
  type IPythonTargetConfig,
  type ISkippableTargetConfig,
  type IStainlessConfig,
  type ITargetsConfig,
  resolveProductionRepo,
  resolveRepositorySlug,
} from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { npmRegistry, pypiRegistry } from '../constants/package-registries.constant.js';
import { rootPackageDirectory } from '../constants/target-package-directory.constant.js';
import { RegistryAuthMethod } from '../enums/registry-auth-method.enum.js';

import type { IGoOptionsModel } from '../interfaces/i-go-options-model.js';
import type { IGoTargetModel } from '../interfaces/i-go-target-model.js';
import type { IMcpServerModel } from '../interfaces/i-mcp-server-model.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { IPythonHttpLimitsModel } from '../interfaces/i-python-http-limits-model.js';
import type { IPythonTargetModel } from '../interfaces/i-python-target-model.js';
import type { IRegistryPublishingModel } from '../interfaces/i-registry-publishing-model.js';
import type { ISdkModel } from '../interfaces/i-sdk-model.js';
import type { ITargetEditionDefaults } from '../interfaces/i-target-edition-defaults.js';
import type { ITargetPackageModel } from '../interfaces/i-target-package-model.js';

import type { CliTargetModelService } from './cli-target-model.service.js';
import type { JsrPublishingModelService } from './jsr-publishing-model.service.js';
import type { TypeScriptTargetModelService } from './typescript-target-model.service.js';

/** The targets whose `package_name` the SDK model lists in `targetPackages`. */
const packagedTargets = ['typescript', 'python', 'go'] as const satisfies ReadonlyArray<
  keyof ITargetsConfig
>;

/** One of the targets `targetPackages` lists. */
type PackagedTarget = (typeof packagedTargets)[number];

/** The config key of the npm publish setting, where its finding is located. */
const npmPublishKey = 'targets.typescript.publish.npm';

/** The same setting as a deprecated `targets.node` config spells it, which validation renamed. */
const nodeNpmPublishKey = 'targets.node.publish.npm';

/** The config key of the PyPI publish setting, where its findings are located. */
const pypiPublishKey = 'targets.python.publish.pypi';

/** The deprecated key of the name on PyPI. */
const pypiPackageNameKey = `${pypiPublishKey}.package_name`;

/**
 * Reads the TypeScript, Python and Go targets' package and options from the config (F22, F23, task
 * 320; F31, M8 task 706).
 *
 * @remarks
 * Every Python and Go field is filled only from the config: a key the config leaves out is
 * `undefined` on the model, and no default is applied here. A default is the target writer's to
 * apply, once the task that settles it (307 for Python, 311 for Go) has cited its evidence. The
 * TypeScript target and its MCP server's cited defaults are built by `TypeScriptTargetModelService`. A target is modelled whenever it
 * is present and not skipped, so its options are kept even without a `package_name`.
 */
export class TargetOptionModelService {
  /**
   * @param typescriptTargetModelService - builds the TypeScript target model, its MCP server and the
   *   MCP package entry (F31).
   * @param cliTargetModelService - builds the CLI target model, which reads the Go model (F30).
   * @param jsrPublishingModelService - reads how the TypeScript package is published to JSR (F39).
   */
  constructor(
    private readonly typescriptTargetModelService: TypeScriptTargetModelService,
    private readonly cliTargetModelService: CliTargetModelService,
    private readonly jsrPublishingModelService: JsrPublishingModelService,
  ) {}

  /**
   * Builds every target's package and the Python and Go target models.
   *
   * @param context - the validated config, its document and the collector.
   * @param editionDefaults - what the editions switch on for the Python and Go targets (F3).
   * @returns `targetPackages` and the TypeScript, Python, Go and CLI models, each `null` when its
   *   target is absent or skipped.
   * @remarks
   * Raises `TypeScript/PublishingWithoutOIDC` (Warning, Stainless's own code) at
   * `targets.typescript.publish.npm` when npm publishing uses a token (F39, task 579). For PyPI
   * (task 580) it raises `Python/PublishingWithoutOIDC` (Warning) at `targets.python.publish.pypi`
   * when the publish uses a token, and `Publish/OidcRequiresUv` (Error) when it uses OIDC on an SDK
   * without uv.
   */
  buildTargets(
    context: Pick<IModelDeclarationContext, 'config' | 'configDocument' | 'collector'>,
    editionDefaults: ITargetEditionDefaults,
  ): Pick<
    ISdkModel,
    'targetPackages' | 'typescriptTarget' | 'pythonTarget' | 'goTarget' | 'cliTarget'
  > {
    const { config } = context;
    const typescriptTarget = this.typescriptTargetModelService.buildTypeScriptTarget(config);
    const targetPackages = this.listTargetPackages(context, typescriptTarget?.mcpServer ?? null);
    const pythonTarget = this.buildPythonTarget(context, editionDefaults.isPythonUvDefault);
    this.reportTokenPublishing(targetPackages, context);
    this.reportPypiPublishing(targetPackages, pythonTarget, context);
    const goTarget = this.buildGoTarget(config, editionDefaults.isNullableMapItemsDefault);
    return {
      targetPackages,
      typescriptTarget,
      pythonTarget,
      goTarget,
      cliTarget: this.cliTargetModelService.buildCliTarget(
        config,
        goTarget,
        editionDefaults.cliEdition,
      ),
    };
  }

  /**
   * Reads each target's `package_name`, in config order: TypeScript's (honoured since M1a) and the
   * Python and Go packages (task 320), so a target's artefacts find its package as TypeScript's do
   * (`requirePackageName`). TypeScript's registries come from `publish.npm` (task 579) and `publish.jsr`, Python's
   * from `publish.pypi` (task 580). Each is the target's root package (`.`); the TypeScript
   * package is followed by its MCP server package when there is one (F31, M8 task 709).
   */
  private listTargetPackages(
    context: Pick<IModelDeclarationContext, 'config' | 'configDocument' | 'collector'>,
    mcpServer: IMcpServerModel | null,
  ): ITargetPackageModel[] {
    const { config } = context;
    return Object.keys(config.targets ?? {}).flatMap((name) => {
      const target = packagedTargets.find((candidate) => candidate === name);
      const packageName = target === undefined ? undefined : config.targets?.[target]?.package_name;
      if (target === undefined || packageName === undefined) {
        return [];
      }
      const targetPackage: ITargetPackageModel = {
        target,
        packageName,
        directory: rootPackageDirectory,
        registries: this.readRegistries(target, context),
        releaseAssetPattern: null,
      };
      const mcpServerPackages = this.typescriptTargetModelService.listMcpServerPackages(
        targetPackage,
        target === 'typescript' ? mcpServer : null,
      );
      return [targetPackage, ...mcpServerPackages];
    });
  }

  /**
   * Reads the registries a target's package is published to: npm and JSR for TypeScript, PyPI for Python.
   * A skipped target is not generated, and `codeflow.publish_packages: false` turns registry
   * publishing off (F39, task 582), so either is published nowhere and raises no publishing finding.
   */
  private readRegistries(
    target: PackagedTarget,
    context: Pick<IModelDeclarationContext, 'config' | 'configDocument' | 'collector'>,
  ): IRegistryPublishingModel[] {
    const { config } = context;
    const targetConfig = config.targets?.[target];
    if (
      targetConfig === undefined ||
      this.isSkipped(targetConfig) ||
      config.codeflow?.publish_packages === false
    ) {
      return [];
    }
    if (target === 'typescript') {
      return [
        ...this.readNpmPublishing(config),
        ...this.jsrPublishingModelService.readPublishing(context),
      ];
    }
    return target === 'python' ? this.readPypiPublishing(config) : [];
  }

  /**
   * Reads `targets.typescript.publish.npm`: `true` or the object form publishes, with
   * `auth_method` defaulting to `access-token` (`targets/typescript.md`, the config reference,
   * retrieved 2026-10-28); `false` or absent publishes nowhere.
   *
   * @returns the npm entry, or none.
   */
  private readNpmPublishing(config: IStainlessConfig): IRegistryPublishingModel[] {
    const npm = config.targets?.typescript?.publish?.npm ?? false;
    if (npm === false) {
      return [];
    }
    return [this.toNpmPublishing(npm === true ? {} : npm, config.codeflow?.release_environment)];
  }

  /**
   * Maps the object form of `publish.npm` (`{}` for `true`) to its registry entry.
   *
   * @param codeflowEnvironment - `codeflow.release_environment`, the default environment.
   * @returns the entry: a token unless `auth_method` is `oidc`, and the environment or `null`.
   */
  private toNpmPublishing(
    settings: INpmPublishConfig,
    codeflowEnvironment: string | undefined,
  ): IRegistryPublishingModel {
    return {
      registry: npmRegistry,
      authMethod: this.toAuthMethod(settings.auth_method),
      releaseEnvironment: settings.release_environment ?? codeflowEnvironment ?? null,
    };
  }

  /** Maps a registry's `auth_method` to the model's: `oidc`, else a token (`access-token`, `api-token`). */
  private toAuthMethod(authMethod: string | undefined): RegistryAuthMethod {
    return authMethod === 'oidc' ? RegistryAuthMethod.oidc : RegistryAuthMethod.token;
  }

  /**
   * Reads `targets.python.publish.pypi`: `true` or the object form publishes, with `auth_method`
   * defaulting to `api-token` (`targets/python.md`, the config reference); `false` or absent
   * publishes nowhere.
   *
   * @returns the PyPI entry, or none.
   */
  private readPypiPublishing(config: IStainlessConfig): IRegistryPublishingModel[] {
    const pypi = config.targets?.python?.publish?.pypi ?? false;
    if (pypi === false) {
      return [];
    }
    return [this.toPypiPublishing(pypi === true ? {} : pypi, config.codeflow?.release_environment)];
  }

  /**
   * Maps the object form of `publish.pypi` (`{}` for `true`) to its registry entry.
   *
   * @param codeflowEnvironment - `codeflow.release_environment`, the default environment.
   * @returns the entry: a token unless `auth_method` is `oidc`, and the environment or `null`.
   */
  private toPypiPublishing(
    settings: IPypiPublishConfig,
    codeflowEnvironment: string | undefined,
  ): IRegistryPublishingModel {
    return {
      registry: pypiRegistry,
      authMethod: this.toAuthMethod(settings.auth_method),
      releaseEnvironment: settings.release_environment ?? codeflowEnvironment ?? null,
    };
  }

  /**
   * Raises `TypeScript/PublishingWithoutOIDC` when the npm publish uses a token.
   *
   * @param targetPackages - the packages just read.
   * @param context - the config document, which locates the finding, and the collector.
   */
  private reportTokenPublishing(
    targetPackages: readonly ITargetPackageModel[],
    context: Pick<IModelDeclarationContext, 'configDocument' | 'collector'>,
  ): void {
    const isTokenPublished = targetPackages.some(({ registries }) =>
      registries.some(
        ({ authMethod, registry }) =>
          registry === npmRegistry && authMethod === RegistryAuthMethod.token,
      ),
    );
    if (!isTokenPublished) {
      return;
    }
    const { positions } = context.configDocument;
    context.collector.add({
      code: 'TypeScript/PublishingWithoutOIDC',
      severity: DiagnosticSeverity.warning,
      message: 'npm publishing uses an NPM_TOKEN secret, not trusted (OIDC) publishing.',
      location: {
        spec: null,
        config: positions.positionOf(npmPublishKey) ?? positions.positionOf(nodeNpmPublishKey),
        surface: null,
      },
      target: 'typescript',
      fix: `Set ${npmPublishKey}.auth_method to oidc once a trusted publisher for publish-npm.yml is set up on npm.`,
    });
  }

  /**
   * Raises the PyPI publishing findings: `Python/PublishingWithoutOIDC` (Warning) when the publish
   * uses a token, and `Publish/OidcRequiresUv` (Error) when it uses OIDC and the SDK does not use
   * uv, because PyPI trusted publishing runs through `uv publish` (F39).
   *
   * @param targetPackages - the packages just read.
   * @param pythonTarget - the Python model, whose `useUv` the edition resolved.
   * @param context - the config document, which locates the findings, and the collector.
   */
  private reportPypiPublishing(
    targetPackages: readonly ITargetPackageModel[],
    pythonTarget: IPythonTargetModel | null,
    context: Pick<IModelDeclarationContext, 'configDocument' | 'collector'>,
  ): void {
    const pypi = targetPackages
      .flatMap(({ registries }) => registries)
      .find(({ registry }) => registry === pypiRegistry);
    if (pypi === undefined) {
      return;
    }
    const { positions } = context.configDocument;
    if (pypi.authMethod === RegistryAuthMethod.token) {
      context.collector.add({
        code: 'Python/PublishingWithoutOIDC',
        severity: DiagnosticSeverity.warning,
        message: 'PyPI publishing uses a PYPI_TOKEN secret, not trusted (OIDC) publishing.',
        location: { spec: null, config: positions.positionOf(pypiPublishKey), surface: null },
        target: 'python',
        fix: `Set ${pypiPublishKey}.auth_method to oidc once a trusted publisher for publish-pypi.yml is set up on PyPI.`,
      });
    } else if (pythonTarget?.useUv !== true) {
      const authMethodKey = `${pypiPublishKey}.auth_method`;
      context.collector.add({
        code: 'Publish/OidcRequiresUv',
        severity: DiagnosticSeverity.error,
        message: 'PyPI trusted (OIDC) publishing needs uv, and this SDK does not use it.',
        location: {
          spec: null,
          config: positions.positionOf(authMethodKey) ?? positions.positionOf(pypiPublishKey),
          surface: null,
        },
        target: 'python',
        fix: 'Use edition python.2025-11-20 or later, or set targets.python.options.use_uv to true.',
      });
    }
  }

  /**
   * Builds the Python target model.
   *
   * @param context - the validated config, its document and the collector.
   * @param isUvDefault - whether the Python edition uses uv by default (`python.2025-11-20`).
   * @returns the model from `targets.python`, `client_settings.python` and
   *   `settings.python`, or `null` when `targets.python` is absent or skipped.
   */
  private buildPythonTarget(
    context: Pick<IModelDeclarationContext, 'config' | 'configDocument' | 'collector'>,
    isUvDefault: boolean,
  ): IPythonTargetModel | null {
    const { config } = context;
    const python = config.targets?.python;
    if (python === undefined || this.isSkipped(python)) {
      return null;
    }
    const options = python.options ?? {};
    const productionRepo = resolveProductionRepo(
      python.production_repo,
      config.organization.github_org,
    );
    return {
      target: 'python',
      packageName: python.package_name,
      projectName: this.readProjectName(python, context),
      productionRepo,
      repositorySlug: resolveRepositorySlug(productionRepo),
      useUv: this.resolveUseUv(options.use_uv, isUvDefault),
      useEagerIterables: options.use_eager_iterables,
      pythonVersionRange: options.python_version_range,
      websocketsExtraName: options.websockets_extra_name,
      standardwebhooksExtraName: options.standardwebhooks_extra_name,
      licenseClassifier: config.settings?.python?.license_classifier,
      defaultHttpLimits: this.readHttpLimits(config),
    };
  }

  /**
   * Reads the name on PyPI: `project_name`, else its deprecated spelling `publish.pypi.package_name`, which raises
   * Stainless's own `Python/PyPiPackageNameDeprecated` (Warning) wherever it is written (F39).
   *
   * @returns the name, or `undefined` when the config gives neither.
   */
  private readProjectName(
    { project_name: projectName, publish }: IPythonTargetConfig,
    { configDocument, collector }: Pick<IModelDeclarationContext, 'configDocument' | 'collector'>,
  ): string | undefined {
    const deprecatedName =
      typeof publish?.pypi === 'object' ? publish.pypi.package_name : undefined;
    if (deprecatedName !== undefined) {
      collector.add({
        code: 'Python/PyPiPackageNameDeprecated',
        severity: DiagnosticSeverity.warning,
        message: `${pypiPackageNameKey} is deprecated${projectName === undefined ? '' : ', and targets.python.project_name is read instead'}.`,
        location: {
          spec: null,
          config: configDocument.positions.positionOf(pypiPackageNameKey),
          surface: null,
        },
        target: 'python',
        fix: 'Move the name to targets.python.project_name.',
      });
    }
    return projectName ?? deprecatedName;
  }

  /** Resolves `use_uv`: the config's value, else `true` where the edition defaults to uv. */
  private resolveUseUv(useUv: boolean | undefined, isUvDefault: boolean): boolean | undefined {
    if (useUv === undefined && isUvDefault) {
      return true;
    }
    return useUv;
  }

  /**
   * Builds the Go target model.
   *
   * @param config - the validated config.
   * @param isNullableMapItemsDefault - whether the Go edition makes `nullable_map_items` default to true.
   * @returns the model from `targets.go`, or `null` when it is absent or skipped.
   */
  private buildGoTarget(
    config: IStainlessConfig,
    isNullableMapItemsDefault: boolean,
  ): IGoTargetModel | null {
    const go = config.targets?.go;
    if (go === undefined || this.isSkipped(go)) {
      return null;
    }
    const productionRepo = resolveProductionRepo(
      go.production_repo,
      config.organization.github_org,
    );
    return {
      target: 'go',
      packageName: go.package_name,
      modulePath: go.module_path,
      productionRepo,
      repositorySlug: resolveRepositorySlug(productionRepo),
      ...this.readGoOptions(go.options),
      nullableMapItems:
        go.options?.nullable_map_items ?? (isNullableMapItemsDefault ? true : undefined),
    };
  }

  /**
   * Reads `client_settings.python.default_http_limits`.
   *
   * @returns the limits, or `undefined` when the config has no such block.
   */
  private readHttpLimits(config: IStainlessConfig): IPythonHttpLimitsModel | undefined {
    const limits = config.client_settings?.python?.default_http_limits;
    if (limits === undefined) {
      return undefined;
    }
    return {
      maxConnections: limits.max_connections,
      maxKeepaliveConnections: limits.max_keepalive_connections,
      keepaliveExpiry: limits.keepalive_expiry,
    };
  }

  /**
   * Reads `targets.go.options`.
   *
   * @returns every Go option the config sets; the rest are `undefined`.
   */
  private readGoOptions(options: IGoOptionsConfig = {}): IGoOptionsModel {
    return {
      goModulePathOverride: options.go_module_path_override,
      optionPackageName: options.option_package_name,
      clientName: options.client_name,
      goLanguageVersion: options.go_language_version,
      codeStyle: options.code_style,
      enableV2: options.enable_v2,
      unionPropertyGetters: options.union_property_getters,
      subtleUnionNaming: options.subtle_union_naming,
      removeParamsSuffix: options.remove_params_suffix,
      pathParamEncoding: options.path_param_encoding,
      escapeHtmlInJson: options.escape_html_in_json,
      nullableMapItems: options.nullable_map_items,
      backCompatOptionsFieldName: options.back_compat_options_field_name,
    };
  }

  /** Tells whether `skip: true` lists the target without generating it (F20). */
  private isSkipped(target: ISkippableTargetConfig): boolean {
    return target.skip === true;
  }
}
