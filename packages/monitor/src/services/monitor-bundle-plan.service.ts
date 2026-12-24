import { join, posix } from 'node:path';

import { ToolchainKind } from '@stainlex/writer-kit';

import {
  bundleDataModuleFileName,
  bundledCheckDirectory,
  bundleRuntimeFileName,
  bundleSummaryFileName,
  bundleTargetLayouts,
  lambdaLayerPaths,
} from '../constants/monitor-bundle.constant.js';
import { maxRedirects } from '../constants/monitor-defaults.constant.js';
import { settingsFileName } from '../constants/monitor-settings.constant.js';
import { slackMaxRetries } from '../constants/slack-delivery.constant.js';
import type { IBundleCopy } from '../interfaces/i-bundle-copy.js';
import type { IBundledFile } from '../interfaces/i-bundled-file.js';
import type { ICheckFileLoad } from '../interfaces/i-check-file-load.js';
import type { ILoadedCheck } from '../interfaces/i-loaded-check.js';
import type { IMonitorApiModel } from '../interfaces/i-monitor-api-model.js';
import type { IMonitorBundlePlan } from '../interfaces/i-monitor-bundle-plan.js';
import type { IMonitorBundleRequest } from '../interfaces/i-monitor-bundle-request.js';
import type { IMonitorBundleSummary } from '../interfaces/i-monitor-bundle-summary.js';
import type { IResolvedResponseSchema } from '../interfaces/i-resolved-response-schema.js';
import type { IMonitorFileSource } from '../ports/monitor-file-source.port.js';
import { trimTrailingSeparators } from '../constants/path-separator.constant.js';
import { ApiModelSnapshotService } from './api-model-snapshot.service.js';
import type { BundleSizeService } from './bundle-size.service.js';
import { runscopeShimPath } from './deno.script-sandbox.js';
import { renderMonitorDataModule } from './monitor-data-module.function.js';
import { PrecompiledValidatorBuilderService } from './precompiled-validator-builder.service.js';
import type { ResponseSchemaService } from './response-schema.service.js';

/** `environments.yml`, beside the check files. */
const environmentsFileName = 'environments.yml';

/** The step scripts a check can hold. */
const scriptPhases = ['before', 'after'] as const;

/**
 * Decides everything a bundle will write, writing nothing (F48, M16 design §6 steps 3 to 7, appendix §B.1).
 *
 * @remarks
 * The plan is a pure function of the checks, the SDK model, the runtime, the seeded Deno and the CLI version: nothing
 * reads the clock, the environment or a secret, so two bundles of the same inputs are the same bytes (P3).
 */
export class MonitorBundlePlanService {
  private readonly precompiledValidatorBuilderService = new PrecompiledValidatorBuilderService();

  private readonly apiModelSnapshotService = new ApiModelSnapshotService();

  /**
   * @param fileSource - reads the check files' text, as the loader read it.
   * @param responseSchemaService - finds every response schema a `matchesSchema` step can reach.
   * @param bundleSizeService - measures the bundle before it is written.
   * @param cliVersion - the stainlex CLI's own version, which the data module carries for the `user-agent`.
   */
  constructor(
    private readonly fileSource: IMonitorFileSource,
    private readonly responseSchemaService: ResponseSchemaService,
    private readonly bundleSizeService: BundleSizeService,
    private readonly cliVersion: string,
  ) {}

  /**
   * Plans a bundle of checks that loaded without an Error.
   *
   * @param request - the target, the check directory, the runtimes and the seeded Deno.
   * @param load - the loaded checks.
   * @param apiModel - the SDK model when a check needs it, else `null`.
   * @returns the text files, the copies and the summary. The Lambda layer (Deno, its cache, the shim) is planned only
   *   when a check has a script; Deno is resolved only then.
   */
  plan(
    request: IMonitorBundleRequest,
    load: ICheckFileLoad,
    apiModel: IMonitorApiModel | null,
  ): IMonitorBundlePlan {
    const layout = bundleTargetLayouts[request.target];
    const scripts = load.checks.reduce((total, check) => total + this.countScripts(check), 0);
    const files = this.collectFiles(request.checkDirectory, load);
    const isHoldingSettings = files.some(
      ({ path }) => path === `${bundledCheckDirectory}/${settingsFileName}`,
    );
    const validators = this.precompiledValidatorBuilderService.build(
      this.collectResponseSchemas(load, apiModel),
      isHoldingSettings,
    );
    const dataModule = renderMonitorDataModule({
      target: request.target,
      cliVersion: this.cliVersion,
      files,
      apiModel: apiModel === null ? null : this.apiModelSnapshotService.toSnapshot(apiModel),
      validatorFactorySource: validators.factorySource,
      hasScripts: scripts > 0,
    });
    const copies: IBundleCopy[] = [
      {
        source: join(request.runtimeDirectory, request.target, bundleRuntimeFileName),
        path: posix.join(layout.functionDirectory, bundleRuntimeFileName),
      },
      ...(scripts > 0 && layout.areScriptsSupported ? this.planLayer(request) : []),
    ];
    const summary: IMonitorBundleSummary = {
      checks: load.checks.length,
      files: files.length,
      scripts,
      steps: load.checks.reduce((total, check) => total + check.steps.length, 0),
      target: request.target,
      unzippedBytes:
        this.bundleSizeService.measureTexts([dataModule]) +
        this.bundleSizeService.measurePaths(copies.map(({ source }) => source)),
      validators: validators.validatorCount,
      worstCaseRequests: this.countWorstCaseRequests(load.checks),
    };
    return {
      files: [
        {
          path: posix.join(layout.functionDirectory, bundleDataModuleFileName),
          text: dataModule,
          check: null,
        },
        { path: bundleSummaryFileName, text: `${JSON.stringify(summary, null, 2)}\n`, check: null },
      ],
      copies,
      summary,
    };
  }

  /**
   * The monitor files the data module carries, each moved under {@link bundledCheckDirectory}.
   *
   * @param checkDirectory - `--dir`, as the loader read it.
   * @param load - the loaded checks.
   * @returns every check file, and `environments.yml` and `config.yml` when present, with its text, sorted by path.
   */
  private collectFiles(checkDirectory: string, load: ICheckFileLoad): IBundledFile[] {
    const root = trimTrailingSeparators(checkDirectory);
    const paths = [
      ...load.checks.map((check) => check.path),
      ...[environmentsFileName, settingsFileName]
        .map((fileName) => `${root}/${fileName}`)
        .filter((path) => this.fileSource.exists(path)),
    ];
    const decoder = new TextDecoder();
    return paths
      .map((path) => ({
        path: `${bundledCheckDirectory}/${path.slice(root.length + 1)}`,
        text: decoder.decode(this.fileSource.readFile(path)),
      }))
      .sort((left, right) => (left.path < right.path ? -1 : 1));
  }

  /**
   * The response schemas to pre-compile: every one the spec declares, when a check has a `matchesSchema` assertion.
   *
   * @param load - the loaded checks.
   * @param apiModel - the SDK model, or `null`.
   * @returns the schemas; empty when no check matches a schema or there is no model.
   */
  private collectResponseSchemas(
    load: ICheckFileLoad,
    apiModel: IMonitorApiModel | null,
  ): IResolvedResponseSchema[] {
    const isMatchingSchemas = load.checks.some((check) =>
      check.steps.some(({ config }) =>
        (config.assert ?? []).some((assertion) => assertion.matchesSchema === true),
      ),
    );
    return apiModel !== null && isMatchingSchemas
      ? this.responseSchemaService.resolveEvery(apiModel)
      : [];
  }

  /**
   * The Lambda layer: the seeded Deno, its `DENO_DIR` and the Runscope shim (appendix §B.1, spike 1001).
   *
   * @param request - the toolchain that finds Deno and the seeded `DENO_DIR`.
   * @returns the three copies.
   */
  private planLayer(request: IMonitorBundleRequest): IBundleCopy[] {
    return [
      { source: request.toolchain.resolve(ToolchainKind.deno), path: lambdaLayerPaths.denoBinary },
      { source: request.denoDirectory, path: lambdaLayerPaths.denoDirectory },
      { source: runscopeShimPath, path: lambdaLayerPaths.shim },
    ];
  }

  /** The `before` and `after` scripts of a check's steps. */
  private countScripts(check: ILoadedCheck): number {
    return check.steps.reduce(
      (total, { config }) =>
        total + scriptPhases.filter((phase) => config.scripts?.[phase] !== undefined).length,
      0,
    );
  }

  /**
   * The most outbound requests one run can make (design §6 step 7, review fix round 1): each attempt of a check's
   * request and `call` steps follows up to `maxRedirects` redirects, and each distinct Slack webhook's post retries a
   * `429` up to `slackMaxRetries` times. Script fetches are not bounded, and are not counted.
   */
  private countWorstCaseRequests(checks: readonly ILoadedCheck[]): number {
    const requests = checks.reduce((total, check) => {
      const sending = check.steps.filter(
        ({ config }) => config.request !== undefined || config.call !== undefined,
      );
      return total + sending.length * ((check.file.retries ?? 0) + 1) * (maxRedirects + 1);
    }, 0);
    const webhooks = new Set(checks.flatMap((check) => check.file.slack?.webhook ?? []));
    return requests + webhooks.size * (slackMaxRetries + 1);
  }
}
