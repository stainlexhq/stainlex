import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ChildProcessService,
  childProcessKillGraceMs,
  createStainlexCore,
  EnvService,
  type IStainlexCore,
} from '@stainlex/core';
import { FailOnThreshold } from '@stainlex/diagnostics';
import { Ajv } from 'ajv';

import {
  apiUrlVariable,
  repositoryVariable,
  tokenVariable,
} from '../../apps/action/src/constants/sync-mode.constant.js';
import { createBuildModeRunner } from '../../apps/action/src/action.module.js';
import type { IActionInputs } from '../../apps/action/src/interfaces/i-action-inputs.js';
import type { IActionModeOutcome } from '../../apps/action/src/interfaces/i-action-mode-outcome.js';
import { ActionInputService } from '../../apps/action/src/services/action-input.service.js';
import type { IAdoptJsonReport } from '../../apps/cli/src/interfaces/i-adopt-json-report.js';
import { adoptResultSchema } from '../../apps/cli/src/schemas/adopt-result.schema.js';
import { CliProgramService } from '../../apps/cli/src/services/cli-program.service.js';
import {
  CapturingReporter,
  FakeHostProcess,
} from '../../apps/cli/src/services/cli-program.spec-support.js';
import { ExitCodeService } from '../../apps/cli/src/services/exit-code.service.js';
import type { IScriptedGithubApi } from '../support/interfaces/i-scripted-github-api.js';
import { readPinnedInputs } from './adoption-regeneration-baseline.js';
import { commitAll, git } from './adoption-regeneration-git.js';
import type { IAdoptionCliRun } from './interfaces/i-adoption-cli-run.js';
import type { IAdoptionInputs } from './interfaces/i-adoption-inputs.js';
import type { IRegenerationLayout } from './interfaces/i-regeneration-layout.js';
import { repositoryRoot } from './parity-run-support.js';

/** The identity adopt commits G1 as (`--bot-identity`). */
const botIdentity = 'acme-codegen[bot] <codegen@example.invalid>';

/** The action inputs of every build: none set, failing on an Error as the CLI's default does. */
const buildModeInputs: IActionInputs = {
  values: new Map<string, string>(),
  failOn: FailOnThreshold.error,
  guessConfig: false,
  multipleCommitMessages: null,
  makeComment: false,
  pushConfigBranch: false,
  ignoredInputs: [],
};

/**
 * The freeze `--frozen-at` names: a fixed instant after every commit the repository is built with,
 * so each run passes the same arguments (P3).
 */
const frozenAt = '2099-01-01T00:00:00.000Z';

/** Checks `adopt --format json` output against the CLI's own result schema. */
const ajv = new Ajv({ allErrors: true });
const isAdoptJsonReport = ajv.compile<IAdoptJsonReport>(adoptResultSchema);

/**
 * Runs stainlex's two entry points against one adoption fixture's repository: `adopt --push` through
 * the CLI program, and M6's `build --integrate --push` through the action's `build` mode. Each run's
 * output is kept in the fixture's scratch directory as `run-<n>-<command>`.
 */
export class AdoptionRegenerationRunner {
  /** How many runs were made: numbers each run's kept output. */
  private runCount = 0;

  /**
   * @param layout - where the repository lives and what it is built from.
   * @param api - the scripted GitHub API, the forge.
   */
  constructor(
    private readonly layout: IRegenerationLayout,
    private readonly api: IScriptedGithubApi,
  ) {}

  /**
   * Runs `stainlex adopt <clone> --push` for real with the pinned spec and the pinned config's own
   * bytes, whichever G0 is: adopt builds every enabled target in scratch and takes as T1 the one
   * whose `production_repo` is this repository.
   *
   * @returns the run.
   */
  adopt(): Promise<IAdoptionCliRun> {
    const { root, fixture, workingPath } = this.layout;
    return this.runCli(join(root, 'start'), [
      'adopt',
      workingPath,
      '--frozen-at',
      frozenAt,
      '--spec',
      join(repositoryRoot, fixture.specPath),
      '--config',
      join(repositoryRoot, fixture.configPath),
      '--bot-identity',
      botIdentity,
      '--push',
      '--format',
      'json',
    ]);
  }

  /**
   * Runs M6's `build --integrate --push` on the clone from a spec and config, through the action's
   * `build` mode (586-F): the same integrate chain the CLI runs, with the GitHub review host at the
   * target's repository, so a conflict review is a pull request on the scripted API. The CLI's own
   * `build --integrate` reviews on `LocalGitHost` (branches only, no forge request). The SDK's tests
   * are skipped, as `--skip-tests` does; the type-check vet still runs. The fixture's
   * `selectedTargets` are passed as `--target` is (D110), so a config whose other targets this
   * workspace does not map integrates this repository's target alone.
   *
   * @param inputs - the spec and config the build reads.
   * @returns the build's diagnostics and its failure, if any.
   */
  async integrate(inputs: IAdoptionInputs): Promise<IActionModeOutcome> {
    const { root, fixture } = this.layout;
    const workspace = join(root, 'workspace');
    if (!existsSync(join(workspace, '.git'))) {
      // The build diffs from the checkout's first parent for its commit message (F38), so the
      // workspace's history starts at the pinned inputs G0 was built from.
      this.writeWorkspace(workspace, readPinnedInputs(fixture));
      git(workspace, ['init', '--quiet', '--initial-branch=main']);
      commitAll(workspace, 'the pinned inputs');
    }
    this.writeWorkspace(workspace, inputs);
    commitAll(workspace, `the inputs of run ${String(this.runCount + 1)}`);
    const core = createStainlexCore({
      clock: { now: () => new Date(0) },
      random: { nextFloat: () => 0.5 },
    });
    const testsSkipped: Pick<IStainlexCore, 'build' | 'diff' | 'init'> = {
      build: (request) =>
        core.build({
          ...request,
          isTestStepSkipped: true,
          selectedTargets: fixture.selectedTargets,
        }),
      diff: (request) => core.diff({ ...request, selectedTargets: fixture.selectedTargets }),
      init: (request) => core.init(request),
    };
    const buildMode = createBuildModeRunner(
      testsSkipped,
      new ActionInputService(),
      workspace,
      new ChildProcessService(new EnvService(), childProcessKillGraceMs),
    );
    const outcome = await buildMode.run(buildModeInputs, {
      [repositoryVariable]: fixture.productionRepo,
      [apiUrlVariable]: this.api.origin,
      [tokenVariable]: 'token',
    });
    this.runCount += 1;
    writeFileSync(
      join(root, `run-${String(this.runCount).padStart(2, '0')}-build.json`),
      `${JSON.stringify({ error: outcome.error?.message ?? null, diagnostics: outcome.diagnostics }, null, 2)}\n`,
    );
    return outcome;
  }

  /**
   * Writes a spec, a config and the workspace file that points the target at the working clone.
   *
   * @param workspace - the API repository's checkout.
   * @param inputs - the spec and config.
   */
  private writeWorkspace(workspace: string, inputs: IAdoptionInputs): void {
    mkdirSync(join(workspace, '.stainlex'), { recursive: true });
    writeFileSync(join(workspace, 'openapi.yml'), inputs.specText);
    writeFileSync(join(workspace, 'stainlex.yml'), inputs.configText);
    writeFileSync(
      join(workspace, '.stainlex', 'workspace.json'),
      `${JSON.stringify(
        {
          openapi_spec: '../openapi.yml',
          stainless_config: '../stainlex.yml',
          targets: {
            [this.layout.fixture.target]: {
              output_path: this.layout.workingPath.replaceAll('\\', '/'),
            },
          },
        },
        null,
        2,
      )}\n`,
    );
  }

  /**
   * Runs the CLI in process with the real pipeline and a fixed clock; the spec points `GITHUB_API_URL`
   * and `GITHUB_TOKEN` at the scripted forge.
   *
   * @param cwd - where it runs.
   * @param args - the arguments after `stainlex`.
   * @returns the run.
   */
  private async runCli(cwd: string, args: readonly string[]): Promise<IAdoptionCliRun> {
    const reporter = new CapturingReporter();
    const exitCode = await new CliProgramService(
      () =>
        createStainlexCore({ clock: { now: () => new Date(0) }, random: { nextFloat: () => 0.5 } }),
      reporter,
      new ExitCodeService(),
      new FakeHostProcess(),
    ).run(['node', 'stainlex', ...args], cwd);
    this.runCount += 1;
    writeFileSync(
      join(this.layout.root, `run-${String(this.runCount).padStart(2, '0')}-${args[0] ?? ''}.txt`),
      `exit ${String(exitCode)}
${reporter.stdout}
--- stderr
${reporter.stderr}`,
    );
    const report: unknown = JSON.parse(reporter.stdout);
    if (!isAdoptJsonReport(report)) {
      throw new Error(`adopt printed no valid report: ${ajv.errorsText(isAdoptJsonReport.errors)}`);
    }
    return { exitCode, report, stderr: reporter.stderr };
  }
}
