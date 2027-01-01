import type { INpmPublishConfig, IPypiPublishConfig, IStainlessConfig } from '@stainlex/config';
import { DiagnosticSeverity } from '@stainlex/diagnostics';

import { npmRegistry, pypiRegistry } from '../constants/package-registries.constant.js';
import { RegistryAuthMethod } from '../enums/registry-auth-method.enum.js';
import type { IModelDeclarationContext } from '../interfaces/i-model-declaration-context.js';
import type { IPythonTargetModel } from '../interfaces/i-python-target-model.js';
import type { IRegistryPublishingModel } from '../interfaces/i-registry-publishing-model.js';
import type { ITargetPackageModel } from '../interfaces/i-target-package-model.js';
import type { JsrPublishingModelService } from './jsr-publishing-model.service.js';

/** The config key of the npm publish setting, where its finding is located. */
const npmPublishKey = 'targets.typescript.publish.npm';

/** The same setting as a deprecated `targets.node` config spells it, which validation renamed. */
const nodeNpmPublishKey = 'targets.node.publish.npm';

/** The config key of the PyPI publish setting, where its findings are located. */
const pypiPublishKey = 'targets.python.publish.pypi';

/**
 * Reads which registries a target's package is published to, from `targets.<target>.publish` (F39): npm and JSR for
 * TypeScript, PyPI for Python. Go publishes by tag.
 */
export class RegistryPublishingModelService {
  /**
   * @param jsrPublishingModelService - reads how the TypeScript package is published to JSR.
   */
  constructor(private readonly jsrPublishingModelService: JsrPublishingModelService) {}

  /**
   * Lists the registries of a target that is generated and published.
   *
   * @param target - the target.
   * @param context - the config, its document and the collector.
   * @returns the entries, in a fixed order; none for a target without a registry.
   */
  readRegistries(
    target: string,
    context: Pick<IModelDeclarationContext, 'config' | 'configDocument' | 'collector'>,
  ): IRegistryPublishingModel[] {
    if (target === 'typescript') {
      return [
        ...this.readNpmPublishing(context.config),
        ...this.jsrPublishingModelService.readPublishing(context),
      ];
    }
    return target === 'python' ? this.readPypiPublishing(context.config) : [];
  }

  /**
   * Raises what there is to say of publishing with a token, and of PyPI by OIDC without uv.
   *
   * @param targetPackages - the packages, with their registries.
   * @param pythonTarget - the Python model, whose `useUv` the edition resolved.
   * @param context - the config document, which locates the findings, and the collector.
   */
  reportFindings(
    targetPackages: readonly ITargetPackageModel[],
    pythonTarget: IPythonTargetModel | null,
    context: Pick<IModelDeclarationContext, 'configDocument' | 'collector'>,
  ): void {
    this.reportTokenPublishing(targetPackages, context);
    this.reportPypiPublishing(targetPackages, pythonTarget, context);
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
}
