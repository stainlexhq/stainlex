import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { ITargetsConfig } from '@stainlex/config';
import {
  createDiagnosticsModule,
  type IDiagnostic,
  DiagnosticSeverity,
  FailOnThreshold,
} from '@stainlex/diagnostics';
import { GitRepositoryService } from '@stainlex/repo';
import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import {
  BaselineCompileCheckService,
  BreakingClassifierService,
  type IBaselineCheckRequest,
  type IBaselineCompileOutcome,
  type IBaselineCompileRequest,
  type IBreakingClassification,
  type IPublicSurface,
  type IScratchConfigBuilder,
  type ISurfaceReader,
  SurfaceDiffService,
} from '@stainlex/surface';
import { createPythonModule } from '@stainlex/target-python';
import type {
  IChildProcessOutcome,
  IChildProcessRequest,
  IProcessRunner,
  IToolchain,
} from '@stainlex/writer-kit';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { childProcessKillGraceMs } from '../constants/child-process-kill-grace.constant.js';
import {
  pyrightEntryPath,
  silentCheckEnvironmentListener,
} from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentState } from '../enums/check-environment-state.enum.js';
import type { ICheckEnvironmentRequest } from '../interfaces/i-check-environment-request.js';
import type { ICheckEnvironmentLease } from '../interfaces/i-check-environment-lease.js';
import type { IDiffBaseline } from '../interfaces/i-diff-baseline.js';
import type { IDiffRequest } from '../interfaces/i-diff-request.js';
import type { IDiffSide } from '../interfaces/i-diff-side.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { ChildProcessService } from './child-process.service.js';
import { DiffSurfaceService } from './diff-surface.service.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ToolchainService } from './toolchain.service.js';

/** A reader that reads every SDK as an empty surface: only the baseline routing is under test. */
class EmptySurfaceReader implements ISurfaceReader {
  readonly baselineTests = { directories: ['tests'], filePattern: /\.test\.ts$/ };

  constructor(readonly target: string) {}

  read(): Promise<IPublicSurface> {
    return Promise.resolve({ target: this.target, symbols: [] });
  }

  parseCheckFailures(): [] {
    return [];
  }
}

/** A classifier that finds no change. */
class NoChangeClassifier extends BreakingClassifierService {
  constructor() {
    super(new SurfaceDiffService(), []);
  }

  override classify(): IBreakingClassification {
    return { changes: [], isBreaking: false };
  }
}

/** Where one target's baseline was read from: a repository, or the base build's directory. */
interface IBaselineSource {
  target: string;
  source: string;
}

/** Records each baseline check's source instead of compiling anything. */
class RecordingBaselineCheck extends BaselineCompileCheckService {
  readonly sources: IBaselineSource[] = [];
  readonly releaseBranches: IBaselineSource[] = [];
  readonly configSides: IBaselineSource[] = [];
  readonly environments: Array<IBaselineCheckRequest['checkEnvironment']> = [];

  override check(request: IBaselineCompileRequest): Promise<IBaselineCompileOutcome> {
    this.recordConfigSides(request);
    this.environments.push(request.checkEnvironment);
    this.sources.push({ target: request.target, source: `repository ${request.repositoryPath}` });
    this.releaseBranches.push({ target: request.target, source: request.releaseBranch });
    return Promise.resolve({
      baselineRevision: `tip of ${request.repositoryPath}`,
      checkedFiles: [],
      failures: [],
    });
  }

  override checkDirectory(
    request: IBaselineCheckRequest,
    baselineDirectory: string,
  ): Promise<IBaselineCompileOutcome> {
    this.recordConfigSides(request);
    this.environments.push(request.checkEnvironment);
    this.sources.push({
      target: request.target,
      source: `directory ${baselineDirectory.replaceAll('\\', '/')}`,
    });
    return Promise.resolve({ baselineRevision: null, checkedFiles: [], failures: [] });
  }

  /**
   * Records which side's model each of the request's two config builders was made from, read from
   * the one file each builds.
   *
   * @param request - the check request.
   */
  private recordConfigSides(request: IBaselineCheckRequest): void {
    const sides = [request.buildConfigFiles, request.baseConfigFiles].map(
      (builder) => builder?.('', '')[0]?.path ?? 'none',
    );
    this.configSides.push({ target: request.target, source: sides.join(' then ') });
  }
}

/** Each baseline check's source and release branch, and the baselines the diff reports. */
interface IBaselineRouting {
  sources: readonly IBaselineSource[];
  releaseBranches: readonly IBaselineSource[];
  configSides: readonly IBaselineSource[];
  baselines: readonly IDiffBaseline[];
  environments: ReadonlyArray<IBaselineCheckRequest['checkEnvironment']>;
  diagnostics: readonly IDiagnostic[];
}

/** Whether a spec's diff is offline, and where its head build's output is. */
interface ICompareRun {
  isOffline: boolean;
  headOutputRoot: string;
}

const defaultCompareRun: ICompareRun = {
  isOffline: false,
  headOutputRoot: '/scratch/head-output',
};

const targets = ['go', 'python', 'typescript'];
const toolchain: IToolchain = { resolve: () => 'unused' };
const runner = new ChildProcessService(new EnvService(), childProcessKillGraceMs);
const { pythonWriter } = createPythonModule(new ModelNamingService());

/** The Python check environment a diff spec is given, and how many leases it has handed out and got back. */
class FakeCheckEnvironments {
  leases = 0;
  offlineRequests: boolean[] = [];
  releases = 0;

  constructor(private readonly state: CheckEnvironmentState) {}

  prepare(request: ICheckEnvironmentRequest): Promise<ICheckEnvironmentLease> {
    this.leases += 1;
    this.offlineRequests.push(request.isOffline);
    return Promise.resolve({
      state: this.state,
      environment:
        this.state === CheckEnvironmentState.ready
          ? { pythonInterpreter: '/cache/venv/bin/python', pyright: '/cache/pyright/index.js' }
          : null,
      uncheckedReason: this.state === CheckEnvironmentState.ready ? null : 'uv was not found',
      release: () => {
        this.releases += 1;
        return Promise.resolve();
      },
    });
  }
}

/**
 * A process runner that runs nothing (P8): it records each request, answers the venv Python's `purelib`
 * question with a scratch directory, and "installs" pyright and the venv where uv and npm are asked to.
 */
class RecordingProcessRunner implements IProcessRunner {
  readonly requests: IChildProcessRequest[] = [];

  constructor(private readonly purelib: string) {}

  run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.requests.push(request);
    const stdout = request.args.includes('-c') ? `${this.purelib}\n` : '';
    return Promise.resolve({
      exitCode: 0,
      signal: null,
      timedOut: false,
      spawnError: null,
      stdout,
      stderr: '',
      output: stdout,
      outputHead: '',
      outputChars: stdout.length,
      isOutputCut: false,
    });
  }

  /** The requests that would download or install something: uv's and npm's, never the venv Python's. */
  listInstallSteps(): IChildProcessRequest[] {
    return this.requests.filter(({ args }) => !args.includes('-c'));
  }
}

describe('DiffSurfaceService: whose baseline each target is checked against (M6 task 587)', () => {
  let model: ISdkModel;

  beforeAll(async () => {
    model = await buildAcmeSdkModel();
  });

  /**
   * Compares three targets under `--breaking` with the given SDK repositories.
   *
   * @returns each target's recorded baseline source and the baselines the diff reports.
   */
  async function compare(
    repositories: Pick<IDiffRequest, 'sdkRepository' | 'sdkRepositoryByTarget'>,
    headTargets: ITargetsConfig = {},
    environments: Pick<PythonCheckEnvironmentService, 'prepare'> = new FakeCheckEnvironments(
      CheckEnvironmentState.notNeeded,
    ),
    { isOffline, headOutputRoot }: ICompareRun = defaultCompareRun,
  ): Promise<IBaselineRouting> {
    const baselineCheck = new RecordingBaselineCheck(
      new GitRepositoryService(runner, 'git'),
      runner,
      toolchain,
      { timeoutMs: 1000, outputLimitChars: 100 },
    );
    const service = new DiffSurfaceService({
      readers: targets.map((target) => new EmptySurfaceReader(target)),
      breakingClassifierService: new NoChangeClassifier(),
      baselineCompileCheckService: baselineCheck,
      checkCommandsByTarget: new Map(),
      pythonCheckEnvironmentService: environments,
      writers: [pythonWriter],
      createConfigBuilder:
        (_target, sideModel): IScratchConfigBuilder =>
        () => [{ path: sideModel === model ? 'head model' : 'base model', bytes: Buffer.alloc(0) }],
    });
    const side = (
      outputRoot: string,
      sideModel: ISdkModel,
      sideTargets: ITargetsConfig = {},
    ): IDiffSide => ({
      outputRoot,
      model: sideModel,
      targets: sideTargets,
      writtenTargets: targets,
      suppressionRules: [],
      pathScope: { rootDirectory: '/workspace', knownPaths: [] },
      diagnostics: [],
    });
    const collector = createDiagnosticsModule().createCollector();
    const outcome = await service.compare({
      request: {
        startDirectory: '/workspace',
        configOverride: null,
        specOverrides: [],
        isVerbose: false,
        allowRemoteRefs: false,
        failOn: FailOnThreshold.error,
        base: 'main',
        head: null,
        isBreaking: true,
        isOffline,
        ...repositories,
      },
      base: side('/scratch/base-output', { ...model }),
      head: side(headOutputRoot, model, headTargets),
      collector,
    });
    return {
      sources: baselineCheck.sources,
      releaseBranches: baselineCheck.releaseBranches,
      configSides: baselineCheck.configSides,
      baselines: outcome.baselines,
      environments: baselineCheck.environments,
      diagnostics: collector.list(),
    };
  }

  it('checks each target against its own repository, and a target with none against its own base build', async () => {
    const { sources, baselines } = await compare({
      sdkRepository: null,
      sdkRepositoryByTarget: new Map([
        ['typescript', '/repos/acme-node'],
        ['python', '/repos/acme-python'],
      ]),
    });

    expect(sources).toEqual([
      { target: 'go', source: 'directory /scratch/base-output/go' },
      { target: 'python', source: 'repository /repos/acme-python' },
      { target: 'typescript', source: 'repository /repos/acme-node' },
    ]);
    expect(baselines.map(({ target, baselineRevision }) => [target, baselineRevision])).toEqual([
      ['go', null],
      ['python', 'tip of /repos/acme-python'],
      ['typescript', 'tip of /repos/acme-node'],
    ]);
  });

  it('never falls back from the map to the one --sdk-repo repository', async () => {
    const { sources } = await compare({
      sdkRepository: '/repos/acme-node',
      sdkRepositoryByTarget: new Map([['typescript', '/repos/acme-node']]),
    });

    expect(sources.map(({ source }) => source)).toEqual([
      'directory /scratch/base-output/go',
      'directory /scratch/base-output/python',
      'repository /repos/acme-node',
    ]);
  });

  it('without a map, checks every target against --sdk-repo, as stainlex diff does', async () => {
    const { sources } = await compare({ sdkRepository: '/repos/acme-node' });

    expect(sources.map(({ source }) => source)).toEqual([
      'repository /repos/acme-node',
      'repository /repos/acme-node',
      'repository /repos/acme-node',
    ]);
  });

  it("baselines each target against the head config's release branch: publish.release.branch, then #branch, then main (F38, M6-H)", async () => {
    const { releaseBranches } = await compare(
      { sdkRepository: '/repos/acme' },
      {
        typescript: {
          production_repo: 'acme/acme-node',
          publish: { release: { branch: 'develop' } },
        },
        python: { production_repo: 'acme/acme-python#release' },
      },
    );

    expect(releaseBranches).toEqual([
      { target: 'go', source: 'main' },
      { target: 'python', source: 'release' },
      { target: 'typescript', source: 'develop' },
    ]);
  });

  it("builds the head's check configs from the head model and the base build's from the base model (U2)", async () => {
    const { configSides } = await compare({ sdkRepository: null });

    expect(configSides).toEqual([
      { target: 'go', source: 'head model then base model' },
      { target: 'python', source: 'head model then base model' },
      { target: 'typescript', source: 'head model then base model' },
    ]);
  });

  it("checks an SDK repository's baseline with no check configs, as its released tree may name another package than the base model (U2)", async () => {
    const { configSides } = await compare({
      sdkRepository: null,
      sdkRepositoryByTarget: new Map([['typescript', '/repos/acme-node']]),
    });

    expect(configSides).toEqual([
      { target: 'go', source: 'head model then base model' },
      { target: 'python', source: 'head model then base model' },
      { target: 'typescript', source: 'head model then none' },
    ]);
  });

  it("hands the baseline check the head build's Python check environment and releases it", async () => {
    const environments = new FakeCheckEnvironments(CheckEnvironmentState.ready);

    const routing = await compare({ sdkRepository: null }, {}, environments);

    // Go and TypeScript have no writer in this spec; only Python's is registered.
    expect(routing.environments.filter((environment) => environment !== undefined)).toEqual([
      { pythonInterpreter: '/cache/venv/bin/python', pyright: '/cache/pyright/index.js' },
    ]);
    expect(environments.leases).toBe(1);
    expect(environments.releases).toBe(1);
  });

  it('asks for a cached-only check environment when the diff is offline', async () => {
    const environments = new FakeCheckEnvironments(CheckEnvironmentState.ready);

    await compare({ sdkRepository: null }, {}, environments, {
      isOffline: true,
      headOutputRoot: '/scratch/head-output',
    });

    expect(environments.offlineRequests).toEqual([true]);
  });

  it('refuses the baseline check when its check environment could not be had, and releases it', async () => {
    const environments = new FakeCheckEnvironments(CheckEnvironmentState.notChecked);

    await expect(compare({ sdkRepository: null }, {}, environments)).rejects.toThrow(
      'The baseline check could not run pyright: uv was not found.',
    );
    expect(environments.releases).toBe(1);
  });

  it('releases the check environment when it is unavailable and runs no baseline check', async () => {
    const environments = new FakeCheckEnvironments(CheckEnvironmentState.unavailable);

    const routing = await compare({ sdkRepository: null }, {}, environments);

    expect(routing.sources.map(({ target }) => target)).toEqual(['go', 'typescript']);
    expect(environments.releases).toBe(1);
  });

  describe('with --offline and the real check environment over a fake process runner (M18 task 1356)', () => {
    let root: string;
    let cacheDirectory: string;
    let headOutputRoot: string;
    let processes: RecordingProcessRunner;

    /** The real environment service, whose cache is the temporary one, never the user's. */
    function createEnvironments(): PythonCheckEnvironmentService {
      return new PythonCheckEnvironmentService({
        processRunner: processes,
        toolchainService: new ToolchainService(new EnvService()),
        cacheDirectory,
        timeoutMs: 1_000,
        listener: silentCheckEnvironmentListener,
      });
    }

    beforeEach(() => {
      root = mkdtempSync(join(tmpdir(), 'stainlex-diff-offline-'));
      cacheDirectory = join(root, 'cache');
      headOutputRoot = join(root, 'head-output');
      mkdirSync(join(headOutputRoot, 'python'), { recursive: true });
      writeFileSync(join(headOutputRoot, 'python', 'pyproject.toml'), '[project]\nname = "acme"\n');
      writeFileSync(join(headOutputRoot, 'python', 'requirements-dev.lock'), 'pydantic==2.12.5\n');
      processes = new RecordingProcessRunner(join(root, 'site-packages'));
      mkdirSync(join(root, 'site-packages'), { recursive: true });
      vi.stubEnv('STAINLEX_CACHE_DIR', cacheDirectory);
      // Any executable file stands for uv: the fake runner never starts it.
      vi.stubEnv('STAINLEX_TOOLCHAIN_UV', process.execPath);
      vi.stubEnv('STAINLEX_TOOLCHAIN_PYRIGHT', '');
    });

    afterEach(() => {
      vi.unstubAllEnvs();
      rmSync(root, { recursive: true, force: true });
    });

    it('diff --offline uses a seeded environment and downloads nothing', async () => {
      const pyrightDirectory = new ToolchainService(
        new EnvService(),
      ).resolvePinnedPyrightDirectory();
      mkdirSync(join(pyrightDirectory, 'node_modules', 'pyright'), { recursive: true });
      writeFileSync(join(pyrightDirectory, pyrightEntryPath), '// pyright');
      const seeding = await createEnvironments().prepare(
        {
          writer: pythonWriter,
          sdkPath: join(headOutputRoot, 'python'),
          isOffline: false,
        },
        createDiagnosticsModule().createCollector(),
      );
      await seeding.release();
      processes.requests.length = 0;

      const routing = await compare({ sdkRepository: null }, {}, createEnvironments(), {
        isOffline: true,
        headOutputRoot,
      });

      expect(processes.listInstallSteps()).toEqual([]);
      expect(routing.diagnostics).toEqual([]);
      expect(routing.environments.filter((environment) => environment !== undefined)).toHaveLength(
        1,
      );
    });

    it('diff --offline on a cold cache reports Toolchain/EnvironmentUnavailable', async () => {
      const routing = await compare({ sdkRepository: null }, {}, createEnvironments(), {
        isOffline: true,
        headOutputRoot,
      });

      expect(routing.diagnostics).toMatchObject([
        { code: 'Toolchain/EnvironmentUnavailable', severity: DiagnosticSeverity.error },
      ]);
      expect(processes.requests).toEqual([]);
      expect(routing.sources.map(({ target }) => target)).toEqual(['go', 'typescript']);
    });
  });
});
