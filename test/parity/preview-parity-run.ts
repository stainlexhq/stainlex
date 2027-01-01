import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, relative } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue, FailOnThreshold } from '@stainlex/diagnostics';
import type { IParityFixtureRequest } from '@stainlex/migrate';

import type { BuildService } from '../../packages/core/src/services/build.service.js';
import { FixtureTier } from './enums/fixture-tier.enum.js';
import { ApiMdMissingException } from './exceptions/api-md-missing.exception.js';
import { restrictToFixtureChecks } from './fixture-check-scope.js';
import { fixtureMatrix } from './fixture-matrix.js';
import type { IBuildRefusal } from './interfaces/i-build-refusal.js';
import type { ILaidCustomCode } from './interfaces/i-laid-custom-code.js';
import type { IPairingProbeOutcome } from './interfaces/i-pairing-probe-outcome.js';
import type { IParityFixture } from './interfaces/i-parity-fixture.js';
import type { IParityRunOutcome } from './interfaces/i-parity-run-outcome.js';
import type { IPreviewParityInput } from './interfaces/i-preview-parity-input.js';
import type { IPreviewParityTarget } from './interfaces/i-preview-parity-target.js';
import { probeApiMdPairing } from './pairing-probe.js';
import {
  commitBaselineRepository,
  listRefusingCodes,
  noteParityResult,
  readIdempotencyHeader,
  readPinnedFile,
  referenceCache,
  repositoryRoot,
  requirePinnedSpec,
  toSingleTargetConfig,
  writeResultFile,
} from './parity-run-support.js';
import { createPreviewBuildService } from './preview-build-pipeline.js';
import { recordSkippedTestFixture } from './skipped-test-fixtures.js';
import { overlayCustomCode } from './typescript-parity-run.js';

/** Each preview target's build service, created on first use. */
const buildServices = new Map<string, BuildService>();

/**
 * One parity run of a fixture whose writer is preview (M7 tasks 634 and 635): a build on its pinned
 * config and spec, then the task-631 parity runner on the new SDK against the fixture's baseline.
 *
 * @remarks
 * - The new SDK is built through `createPreviewBuildService` with the test step skipped: the
 *   baseline's tests, not the generated ones, are what parity checks.
 * - A build that refuses writes no new SDK, so no check can run; the refusing codes are recorded in
 *   `build-refusal.json`, one fix row per code.
 * - The baseline is the pinned tree, committed with a fixed identity and date under `baselineRef`, so
 *   the runner resolves and archives it as it would a real SDK repository.
 * - The input's `baselineNote` is written into `build-refusal.json` or `parity-result.json`.
 * - Before the comparison, the baseline's custom code (the target's `customCodeDirectories`) is laid
 *   over the new SDK, as the TypeScript route lays it (`overlayCustomCode`, P5).
 */
export class PreviewParityRun {
  /** The fixture's scratch directory. */
  private readonly scratchDirectory: string;

  /** The fixture's results directory. */
  private readonly resultsDirectory: string;

  /**
   * @param input - the fixture's inputs.
   * @param target - the target's results, scratch, baseline exclusions and parity runner.
   */
  constructor(
    private readonly input: IPreviewParityInput,
    private readonly target: IPreviewParityTarget,
  ) {
    this.scratchDirectory = join(target.scratchRoot, input.fixtureId);
    this.resultsDirectory = join(target.resultsDirectory, input.fixtureId);
  }

  /**
   * Builds the new SDK and, when it is written, runs the parity checks.
   *
   * @returns how the run ended; also written to the results directory.
   */
  async run(): Promise<IParityRunOutcome> {
    const specPath = requirePinnedSpec(this.input.referencePath, referenceCache, this.fetchHint);
    const configText = this.readConfig();
    rmSync(this.scratchDirectory, { recursive: true, force: true });
    rmSync(this.resultsDirectory, { recursive: true, force: true });
    mkdirSync(this.resultsDirectory, { recursive: true });
    this.writeProject(specPath, configText);
    const refusal = await this.build();
    if (refusal !== null) {
      writeResultFile(join(this.resultsDirectory, 'build-refusal.json'), refusal);
      return { refusal, result: null, parityCodes: [], pairingProbe: null };
    }
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const resultPath = join(this.resultsDirectory, 'parity-result.json');
    const parityRunner = await this.target.createParityRunner();
    const repositoryPath = this.writeBaselineRepository();
    const headDirectory = join(this.projectDirectory, 'out');
    const pairingProbe = this.probeTierCPairing(repositoryPath, headDirectory);
    if (pairingProbe !== null && pairingProbe.checksToRun.length === 0) {
      return { refusal: null, result: null, parityCodes: [], pairingProbe };
    }
    await this.layCustomCode(repositoryPath, headDirectory);
    const request: IParityFixtureRequest = {
      fixture: this.input.fixtureId,
      target: this.target.targetKey,
      repositoryPath,
      baselineRef: this.input.baselineRef,
      headDirectory,
      specPath,
      idempotencyHeader: readIdempotencyHeader(configText),
      writerCheck: null,
      testToolchain: null,
      resultPath,
      collector,
    };
    const result = await parityRunner.run(request);
    const outcome = restrictToFixtureChecks(
      result,
      collector.list().map(({ code }) => code),
      this.requireRow().checks,
    );
    noteParityResult(resultPath, outcome.result ?? result, this.input.baselineNote);
    return {
      ...outcome,
      pairingProbe,
      ...(await recordSkippedTestFixture(parityRunner, request)),
    };
  }

  /**
   * Runs the tier C pairing probe (M7 design section 3.4) on a tier C row, reading the `api.md` of the
   * baseline (R0) and the one the writer wrote, and records the outcome in `pairing-probe.json`. A
   * demoted row runs no check (its `checksToRun` is empty).
   *
   * @param repositoryPath - the baseline repository.
   * @param headDirectory - the new SDK.
   * @returns the probe's outcome, or `null` when the row is not tier C.
   * @throws ApiMdMissingException when a tier C row's baseline or written SDK has no `api.md`.
   */
  private probeTierCPairing(
    repositoryPath: string,
    headDirectory: string,
  ): IPairingProbeOutcome | null {
    const row = this.requireRow();
    if (row.tier !== FixtureTier.c) {
      return null;
    }
    const pairingProbe = probeApiMdPairing(
      row,
      this.readApiMd('stainlex', headDirectory),
      this.readApiMd('R0', repositoryPath),
    );
    writeResultFile(join(this.resultsDirectory, 'pairing-probe.json'), pairingProbe);
    return pairingProbe;
  }

  /**
   * Lays the baseline's custom code (`customCodeDirectories`) over the new SDK, as `adopt` keeps it
   * (P5), carries the baseline manifest lines it builds with (`listCustomCodeRequirements`), and
   * lists both in `custom-code.json`; a target that names no directory lays nothing, carries nothing
   * and writes no list.
   *
   * @param repositoryPath - the baseline repository.
   * @param headDirectory - the new SDK.
   */
  private async layCustomCode(repositoryPath: string, headDirectory: string): Promise<void> {
    const { customCodeDirectories } = this.target;
    if (customCodeDirectories.length === 0) {
      return;
    }
    const overlay = overlayCustomCode(repositoryPath, headDirectory, customCodeDirectories);
    const carriedRequirements =
      (await this.target.listCustomCodeRequirements?.(repositoryPath, headDirectory)) ?? [];
    const laidCustomCode: ILaidCustomCode = { ...overlay, carriedRequirements };
    writeResultFile(join(this.resultsDirectory, 'custom-code.json'), laidCustomCode);
  }

  /**
   * Reads one side's `api.md` for the pairing probe.
   *
   * @param side - whose `api.md` it is (`stainlex` or `R0`).
   * @param directory - the SDK or baseline repository holding it.
   * @returns its text.
   * @throws ApiMdMissingException when the directory has no `api.md`.
   */
  private readApiMd(side: string, directory: string): string {
    const path = join(directory, 'api.md');
    if (!existsSync(path)) {
      throw new ApiMdMissingException(this.input.fixtureId, side, path);
    }
    return readFileSync(path, 'utf8');
  }

  /**
   * Reads the fixture's matrix row, the one source of its tier and checks.
   *
   * @returns the row.
   * @throws Error when the matrix has no row for the fixture.
   */
  private requireRow(): IParityFixture {
    const row = fixtureMatrix.find(({ id }) => id === this.input.fixtureId);
    if (row === undefined) {
      throw new Error(`the fixture matrix has no row ${this.input.fixtureId}`);
    }
    return row;
  }

  /** The build's project directory. */
  private get projectDirectory(): string {
    return join(this.scratchDirectory, 'project');
  }

  /** The command that fetches the fixture's pinned files. */
  private get fetchHint(): string {
    return `run pnpm reference:fetch ${this.input.fixtureId}`;
  }

  /** What the refusal records as the build's route (see `createPreviewBuildService`). */
  private get buildRoute(): string {
    return `core's conformance build service for the preview ${this.target.targetKey} writer (ON-22's route); \`stainlex build\` skips a preview writer`;
  }

  /**
   * Reads the config, hash-checked when it comes from a fetch cache, and cut to the target alone
   * when it is derived.
   *
   * @returns the config the build reads.
   */
  private readConfig(): string {
    const path = join(repositoryRoot, this.input.configPath);
    const configText =
      this.input.configSha256 === null
        ? readFileSync(path, 'utf8')
        : readPinnedFile(path, this.input.configSha256, this.fetchHint);
    return this.input.isDerivedConfig
      ? toSingleTargetConfig(configText, this.target.targetKey)
      : configText;
  }

  /**
   * Writes the build's project: the config and a workspace file naming the pinned spec and the
   * target's output directory.
   *
   * @param specPath - the pinned spec.
   * @param configText - the config.
   */
  private writeProject(specPath: string, configText: string): void {
    const stainlessDirectory = join(this.projectDirectory, '.stainlex');
    mkdirSync(stainlessDirectory, { recursive: true });
    writeFileSync(join(this.projectDirectory, 'stainlex.yml'), configText);
    const workspaceFile = {
      openapi_spec: relative(stainlessDirectory, specPath).replaceAll('\\', '/'),
      stainless_config: '../stainlex.yml',
      targets: { [this.target.targetKey]: { output_path: '../out' } },
    };
    writeFileSync(join(stainlessDirectory, 'workspace.json'), `${JSON.stringify(workspaceFile)}\n`);
  }

  /**
   * Builds the new SDK with the test step skipped.
   *
   * @returns why the build wrote no SDK, or `null` when it wrote one.
   * @throws Error when a build that did not fail wrote no SDK for the target, so a skip never reads
   *   as a pass.
   */
  private async build(): Promise<IBuildRefusal | null> {
    const { targetKey } = this.target;
    const buildService = buildServices.get(targetKey) ?? createPreviewBuildService(targetKey);
    buildServices.set(targetKey, buildService);
    const outcome = await buildService.build({
      startDirectory: this.projectDirectory,
      configOverride: null,
      specOverrides: [],
      isVerbose: false,
      allowRemoteRefs: false,
      failOn: FailOnThreshold.error,
      isTestStepSkipped: true,
      isIntegrating: false,
      isPushing: false,
      isResuming: false,
    });
    if (outcome.isFailing) {
      return {
        fixture: this.input.fixtureId,
        route: this.buildRoute,
        exitCode: null,
        baselineNote: this.input.baselineNote,
        refusingCodes: listRefusingCodes(outcome.diagnostics),
      };
    }
    if (!outcome.writtenTargets.some(({ target }) => target === targetKey)) {
      throw new Error(`the build of ${this.input.fixtureId} wrote no ${targetKey} SDK`);
    }
    return null;
  }

  /**
   * Copies the pinned tree, leaving out the target's excluded names, and commits it under the
   * baseline ref.
   *
   * @returns the repository's path.
   */
  private writeBaselineRepository(): string {
    const repositoryPath = join(this.scratchDirectory, 'baseline-repository');
    cpSync(join(repositoryRoot, this.input.baselineDirectory), repositoryPath, {
      recursive: true,
      dereference: true,
      filter: (source) => !this.target.excludedBaselineNames.includes(basename(source)),
    });
    commitBaselineRepository(repositoryPath, this.input.fixtureId, this.input.baselineRef);
    return repositoryPath;
  }
}
