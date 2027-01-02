import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';

import { ToolchainService } from '@stainlex/core';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import type { IParityFixtureRequest } from '@stainlex/migrate';

import type { IBuildRefusal } from './interfaces/i-build-refusal.js';
import type { ICustomCodeOverlay } from './interfaces/i-custom-code-overlay.js';
import type { INewSdkBuild } from './interfaces/i-new-sdk-build.js';
import type { IParityRunOutcome } from './interfaces/i-parity-run-outcome.js';
import type { ITypescriptParityInput } from './interfaces/i-typescript-parity-input.js';
import type { ITypescriptParityPaths } from './interfaces/i-typescript-parity-paths.js';
import {
  childProcessService,
  commitBaselineRepository,
  createParityRunner,
  envService,
  listRefusingCodes,
  noteParityResult,
  readIdempotencyHeader,
  repositoryRoot,
  requirePinnedSpec,
  writeResultFile,
} from './parity-run-support.js';
import {
  childOutputLimitChars,
  childTimeoutMs,
  parseBuildReport,
  toTypeScriptOnlyConfig,
} from './parity-workspace.js';
import { keepFailedJestReports } from './query-encoder-diagnostic.js';
import { recordSkippedTestFixture } from './skipped-test-fixtures.js';
import {
  BaselineTestToolchain,
  installBaselineToolchain,
} from './typescript-baseline-toolchain.js';
import { createTypescriptWriterCheck } from './typescript-writer-check.js';

/** The built CLI, which builds each new SDK exactly as a user's `stainlex build` would. */
const cliPath = join(repositoryRoot, 'apps/cli/dist/main.js');

/** Where the TS results go (git-ignored): one directory per fixture. */
export const typescriptResultsDirectory = join(repositoryRoot, 'test/parity/results/typescript');

/** The scratch directory the builds and baseline repositories are made in (git-ignored). */
const scratchRoot = join(repositoryRoot, 'test/parity/.tmp/m7-typescript');

/**
 * What the refusal records as the build's route. It builds the TypeScript target only (D110): a config
 * whose other targets have no output path here, such as hypeman's `go` since the Go writer shipped
 * (520-G), would otherwise refuse the run.
 */
const buildRoute =
  'stainlex build --format json --skip-tests --target typescript, with the built CLI';

/**
 * The baseline directories whose files are laid over the new SDK as custom code, as `adopt` keeps
 * custom code over generated code (P5): 633's carried ruling. `src/lib` is where Stainless tells
 * users to put custom code (repo-and-release, "Guidance from [CC]"); that `src/helpers` and
 * `src/_vendor` are hand-written rather than generated is the ruling's reading, UNCONFIRMED.
 * `src/tools` joins them in parity round 5 (task ants5, 2026-12-06): AN 0.85.0's one file there,
 * `src/tools/memory/node.ts`, carries no generated-file banner (D103 item 2), and the M3 rationale
 * table already classes `src/tools` hand-written (`hand-written-modules`).
 */
export const customCodeDirectories: readonly string[] = [
  'src/lib',
  'src/helpers',
  'src/_vendor',
  'src/tools',
];

/**
 * Lays the baseline's custom code over the new SDK, never over a file the new SDK already has.
 *
 * @param baselineDirectory - the baseline's tree.
 * @param headDirectory - the new SDK, which gains the files.
 * @param directories - the baseline directories that hold custom code; TypeScript's by default, a
 *   preview target's own (`IPreviewParityTarget.customCodeDirectories`) for Python and Go.
 * @returns what was laid and what was left out.
 */
export function overlayCustomCode(
  baselineDirectory: string,
  headDirectory: string,
  directories: readonly string[] = customCodeDirectories,
): ICustomCodeOverlay {
  const files = directories
    .filter((directory) => existsSync(join(baselineDirectory, directory)))
    .flatMap((directory) =>
      readdirSync(join(baselineDirectory, directory), { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) =>
          relative(baselineDirectory, join(entry.parentPath, entry.name)).replaceAll('\\', '/'),
        ),
    )
    .sort();
  const collidingFiles = files.filter((path) => existsSync(join(headDirectory, path)));
  const laidFiles = files.filter((path) => !collidingFiles.includes(path));
  for (const path of laidFiles) {
    mkdirSync(dirname(join(headDirectory, path)), { recursive: true });
    cpSync(join(baselineDirectory, path), join(headDirectory, path));
  }
  return { directories, laidFiles, collidingFiles };
}

/** The parity runner, wired by the migrate module as the composition root wires it. */
const parityRunnerService = createParityRunner(
  new ToolchainService(envService),
  keepFailedJestReports(childProcessService, typescriptResultsDirectory),
);

/**
 * One TypeScript fixture's parity run (M7 task 633): `stainlex build` on its pinned config and spec,
 * then the task-631 parity runner on the new SDK against the fixture's baseline.
 *
 * @remarks
 * - The new SDK is built with `--skip-tests` (its type-check still runs): the baseline's tests, not
 *   the generated ones, are what parity checks.
 * - A build that refuses writes no new SDK, so no check can run; the refusing codes are recorded in
 *   `build-refusal.json`, one fix row per code.
 * - The baseline is assembled from `baselineSources`, committed with a fixed identity and date, and
 *   given `baselineRef`, so the runner resolves and archives it as it would a real SDK repository.
 * - The input's `baselineNote` is written into `build-refusal.json` or `parity-result.json`.
 * - Before the comparison, the baseline's custom code (`customCodeDirectories`) is laid over the new
 *   SDK, as `adopt` keeps it (P5), and listed in `custom-code.json`. The baseline's own test
 *   toolchain is installed offline from its pinned lockfile (D106): once for check 1's compile step,
 *   whose packages it resolves first, and once per tree for the jest run (633's carried rulings).
 */
export class TypescriptParityRun {
  /** The fixture's scratch directory. */
  private readonly scratchDirectory: string;

  /** The fixture's results directory. */
  private readonly resultsDirectory: string;

  /**
   * @param input - the fixture's inputs.
   * @param scratchRootDirectory - the directory the fixture's scratch directory is made in; another
   *   spec that builds the same fixture names its own, so the two never remove each other's builds.
   */
  constructor(
    private readonly input: ITypescriptParityInput,
    scratchRootDirectory: string = scratchRoot,
  ) {
    this.scratchDirectory = join(scratchRootDirectory, input.fixtureId);
    this.resultsDirectory = join(typescriptResultsDirectory, input.fixtureId);
  }

  /**
   * Builds the new SDK and, when it is written, runs the three parity checks.
   *
   * @returns how the run ended; also written to the results directory.
   */
  async run(): Promise<IParityRunOutcome> {
    const specPath = this.requirePinnedSpecPath();
    rmSync(this.resultsDirectory, { recursive: true, force: true });
    mkdirSync(this.resultsDirectory, { recursive: true });
    const { configPath, refusal } = await this.buildNewSdk(specPath);
    if (refusal !== null) {
      writeResultFile(join(this.resultsDirectory, 'build-refusal.json'), refusal);
      return { refusal, result: null, parityCodes: [], pairingProbe: null };
    }
    const repositoryPath = this.writeBaselineRepository();
    const headDirectory = this.newSdkDirectory;
    const overlay = overlayCustomCode(repositoryPath, headDirectory);
    writeResultFile(join(this.resultsDirectory, 'custom-code.json'), overlay);
    const toolchainDirectory = mkdtempSync(join(tmpdir(), 'stainlex-parity-ts-check-'));
    try {
      installBaselineToolchain(this.input.fixtureId, toolchainDirectory);
      return await this.compare(
        { repositoryPath, headDirectory, specPath, configPath },
        join(toolchainDirectory, 'node_modules'),
      );
    } finally {
      rmSync(toolchainDirectory, { recursive: true, force: true });
    }
  }

  /**
   * Builds the new SDK from the fixture's pinned config and spec in a fresh scratch directory, and
   * nothing more: no baseline, no check.
   *
   * @param specPath - the pinned spec; by default the fixture's, refused when missing or changed.
   * @returns the project's inputs, and why no SDK was written when the build refused.
   */
  async buildNewSdk(specPath: string = this.requirePinnedSpecPath()): Promise<INewSdkBuild> {
    rmSync(this.scratchDirectory, { recursive: true, force: true });
    const configPath = this.writeProject(specPath);
    return { specPath, configPath, refusal: await this.build() };
  }

  /**
   * Finds the fixture's pinned spec, checked against its recorded hash.
   *
   * @returns the spec's path.
   */
  private requirePinnedSpecPath(): string {
    return requirePinnedSpec(
      this.input.referencePath,
      this.input.cacheDirectory,
      `run pnpm reference:fetch ${this.input.fixtureId} (or pnpm parity:fetch for anthropic)`,
    );
  }

  /** The directory the build writes the new SDK to. */
  get newSdkDirectory(): string {
    return join(this.projectDirectory, 'out');
  }

  /**
   * Runs the parity runner on the new SDK against the baseline, with the baseline's own test
   * toolchain: installed once for check 1's compile step, and once per tree for its jest run.
   *
   * @param paths - the baseline repository, the new SDK, the spec and the config.
   * @param baselineModules - the compile step's installed toolchain's `node_modules`.
   * @returns how the run ended.
   */
  private async compare(
    paths: ITypescriptParityPaths,
    baselineModules: string,
  ): Promise<IParityRunOutcome> {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const resultPath = join(this.resultsDirectory, 'parity-result.json');
    const request: IParityFixtureRequest = {
      fixture: this.input.fixtureId,
      target: 'typescript',
      repositoryPath: paths.repositoryPath,
      baselineRef: this.input.baselineRef,
      headDirectory: paths.headDirectory,
      specPath: paths.specPath,
      idempotencyHeader: readIdempotencyHeader(readFileSync(paths.configPath, 'utf8')),
      writerCheck: await createTypescriptWriterCheck(
        paths.configPath,
        paths.specPath,
        baselineModules,
      ),
      testToolchain: new BaselineTestToolchain(this.input.fixtureId),
      resultPath,
      collector,
    };
    const result = await parityRunnerService.run(request);
    noteParityResult(resultPath, result, this.input.baselineNote);
    return {
      refusal: null,
      result,
      parityCodes: collector.list().map(({ code }) => code),
      pairingProbe: null,
      ...(await recordSkippedTestFixture(parityRunnerService, request)),
    };
  }

  /** The build's project directory. */
  private get projectDirectory(): string {
    return join(this.scratchDirectory, 'project');
  }

  /**
   * Writes the build's project: the config (cut to `typescript` only when derived) and a workspace
   * file naming the pinned spec and the output directory.
   *
   * @param specPath - the pinned spec.
   * @returns the project's config path.
   */
  private writeProject(specPath: string): string {
    const stainlessDirectory = join(this.projectDirectory, '.stainlex');
    mkdirSync(stainlessDirectory, { recursive: true });
    const configText = readFileSync(join(repositoryRoot, this.input.configPath), 'utf8');
    const configPath = join(this.projectDirectory, 'stainlex.yml');
    writeFileSync(
      configPath,
      this.input.isDerivedConfig ? toTypeScriptOnlyConfig(configText) : configText,
    );
    const workspaceFile = {
      openapi_spec: relative(stainlessDirectory, specPath).replaceAll('\\', '/'),
      stainless_config: '../stainlex.yml',
      targets: { typescript: { output_path: '../out' } },
    };
    writeFileSync(join(stainlessDirectory, 'workspace.json'), `${JSON.stringify(workspaceFile)}\n`);
    return configPath;
  }

  /**
   * Runs `stainlex build --format json --skip-tests` in the project.
   *
   * @returns why the build wrote no SDK, or `null` when it wrote one.
   * @throws Error when the CLI printed no report, so a crash is never read as a refusal.
   */
  private async build(): Promise<IBuildRefusal | null> {
    const run = await childProcessService.run({
      command: process.execPath,
      args: [
        cliPath,
        'build',
        '--format',
        'json',
        '--skip-tests',
        '--offline',
        '--target',
        'typescript',
      ],
      cwd: this.projectDirectory,
      environment: {},
      timeoutMs: childTimeoutMs,
      outputLimitChars: childOutputLimitChars,
      isEnvironmentIsolated: false,
    });
    writeFileSync(join(this.scratchDirectory, 'build-report.json'), run.stdout);
    const report = parseBuildReport(run.stdout);
    if (report === null) {
      throw new Error(
        `stainlex build printed no report for ${this.input.fixtureId}: ${run.output}`,
      );
    }
    if (run.exitCode === 0) {
      return null;
    }
    return {
      fixture: this.input.fixtureId,
      route: buildRoute,
      exitCode: run.exitCode,
      baselineNote: this.input.baselineNote,
      refusingCodes: listRefusingCodes(report.diagnostics),
    };
  }

  /**
   * Assembles the baseline from its sources in a fresh repository and commits it under the
   * baseline ref.
   *
   * @returns the repository's path.
   */
  private writeBaselineRepository(): string {
    const repositoryPath = join(this.scratchDirectory, 'baseline-repository');
    mkdirSync(repositoryPath, { recursive: true });
    for (const { directory, entries } of this.input.baselineSources) {
      const sourceDirectory = join(repositoryRoot, directory);
      const names = entries.length > 0 ? entries : readdirSync(sourceDirectory).sort();
      for (const name of names) {
        cpSync(join(sourceDirectory, name), join(repositoryPath, name), {
          recursive: true,
          dereference: true,
        });
      }
    }
    commitBaselineRepository(repositoryPath, this.input.fixtureId, this.input.baselineRef);
    return repositoryPath;
  }
}
