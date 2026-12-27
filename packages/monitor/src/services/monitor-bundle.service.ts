import { cpSync } from 'node:fs';
import { resolve } from 'node:path';

import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';

import { BundleApiModelNeed } from '../enums/bundle-api-model-need.enum.js';
import type { IMonitorBundleOutcome } from '../interfaces/i-monitor-bundle-outcome.js';
import type { IMonitorBundlePlan } from '../interfaces/i-monitor-bundle-plan.js';
import type { IMonitorBundleRequest } from '../interfaces/i-monitor-bundle-request.js';
import type { IMonitorModuleParts } from '../interfaces/i-monitor-module-parts.js';
import { trimTrailingSeparators } from '../constants/path-separator.constant.js';
import type { CheckFileLoaderService } from './check-file-loader.service.js';
import { CheckFileWriterService } from './check-file-writer.service.js';
import type { MonitorBundlePlanService } from './monitor-bundle-plan.service.js';
import type { MonitorBundleRefusalService } from './monitor-bundle-refusal.service.js';

/**
 * Writes a deployable bundle of a check directory for a serverless runner (F48, M16 design §6, appendix §B.1):
 * `stainlex monitor bundle`.
 *
 * @remarks
 * Every refusal (`MonitorBundleRefusalService`) is decided before anything is written: a check-file Error or a literal
 * secret, a script or an email channel on Workers, a missing runtime, Deno or `DENO_DIR`, a Deno for another platform, an SDK model a check
 * needs in its own environment but that cannot be built, a bundle over the runner's size limit, or an output directory
 * that is not absent or empty. Then the text files go through `CheckFileWriterService.writeAll`, which never
 * overwrites a file, and the runtime and the Lambda layer are copied with `cpSync`, which never overwrites either. No
 * environment is read: every secret stays the `{{env.NAME}}` reference the check files hold.
 */
export class MonitorBundleService {
  /**
   * @param checkFileLoaderService - loads and validates the check directory, as `monitor run` does.
   * @param monitorBundlePlanService - decides what the bundle holds.
   * @param parts - the loader that builds the SDK model, when a check reads it, and the start directory.
   * @param monitorBundleRefusalService - decides every refusal and how much the model is needed.
   */
  constructor(
    private readonly checkFileLoaderService: CheckFileLoaderService,
    private readonly monitorBundlePlanService: MonitorBundlePlanService,
    private readonly parts: Pick<IMonitorModuleParts, 'loadApiModel' | 'startDirectory'>,
    private readonly monitorBundleRefusalService: MonitorBundleRefusalService,
  ) {}

  /**
   * Bundles a check directory.
   *
   * @param request - the target, the check directory, the output directory, the build source, the runtimes and the
   *   seeded Deno.
   * @returns the paths written under the output directory (copied directories as one path each), every diagnostic
   *   and the summary; a refused bundle writes nothing and has no summary. The load's warnings are always included.
   */
  async bundle(request: IMonitorBundleRequest): Promise<IMonitorBundleOutcome> {
    const load = this.checkFileLoaderService.load(request.checkDirectory);
    const loadDiagnostics = load.diagnostics.map((diagnostic) =>
      this.monitorBundleRefusalService.toBundleSeverity(diagnostic),
    );
    const isLoadFailing = loadDiagnostics.some(
      ({ severity }) => severity === DiagnosticSeverity.error,
    );
    const loadRefusals = isLoadFailing
      ? []
      : [
          ...this.monitorBundleRefusalService.findScriptRefusals(request.target, load),
          ...this.monitorBundleRefusalService.findChannelRefusals(request.target, load),
          ...this.monitorBundleRefusalService.findSourceRefusals(request, load),
        ];
    if (isLoadFailing || loadRefusals.length > 0) {
      return this.refuse([...loadDiagnostics, ...loadRefusals]);
    }
    const apiModelNeed = this.monitorBundleRefusalService.findApiModelNeed(load);
    const apiModel =
      apiModelNeed === BundleApiModelNeed.none
        ? null
        : await this.parts.loadApiModel.load(request.buildSource);
    if (apiModel === null && apiModelNeed === BundleApiModelNeed.required) {
      return this.refuse([
        ...loadDiagnostics,
        ...this.monitorBundleRefusalService.toApiModelUnavailable(load),
      ]);
    }
    const plan = this.monitorBundlePlanService.plan(request, load, apiModel);
    const planRefusals = [
      ...this.monitorBundleRefusalService.findSizeRefusal(plan.summary),
      ...this.monitorBundleRefusalService.findOccupiedOutput(request.outputDirectory),
    ];
    if (planRefusals.length > 0) {
      return this.refuse([...loadDiagnostics, ...planRefusals]);
    }
    return this.write(request.outputDirectory, plan, loadDiagnostics);
  }

  /**
   * Writes the planned text files exclusively, then copies the runtime and the layer.
   *
   * @param outputDirectory - the absent or empty output directory.
   * @param plan - what to write.
   * @param loadDiagnostics - the load's diagnostics, all below Error.
   * @returns the outcome; a file that appeared mid-write stops the copies (`Monitor/ImportTargetExists`).
   */
  private write(
    outputDirectory: string,
    plan: IMonitorBundlePlan,
    loadDiagnostics: readonly IDiagnostic[],
  ): IMonitorBundleOutcome {
    const root = trimTrailingSeparators(outputDirectory);
    const outputPath = resolve(this.parts.startDirectory ?? '.', outputDirectory);
    const written = new CheckFileWriterService(outputPath).writeAll(plan.files, false);
    if (!written.isFailing) {
      for (const copy of plan.copies) {
        cpSync(copy.source, resolve(outputPath, copy.path), {
          recursive: true,
          errorOnExist: true,
          force: false,
        });
      }
    }
    const copiedPaths = written.isFailing ? [] : plan.copies.map(({ path }) => path);
    const toOutputPath = (path: string): string => `${root}/${path}`;
    return {
      plannedPaths: [...plan.files.map(({ path }) => path), ...plan.copies.map(({ path }) => path)]
        .sort()
        .map(toOutputPath),
      writtenPaths: [...written.writtenPaths, ...copiedPaths].sort().map(toOutputPath),
      diagnostics: [...loadDiagnostics, ...written.diagnostics],
      isFailing: written.isFailing,
      summary: written.isFailing ? null : plan.summary,
    };
  }

  /** A refused bundle: nothing planned or written. */
  private refuse(diagnostics: readonly IDiagnostic[]): IMonitorBundleOutcome {
    return { plannedPaths: [], writtenPaths: [], diagnostics, isFailing: true, summary: null };
  }
}
