import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ChildProcessService, childProcessKillGraceMs, EnvService } from '@stainlex/core';
import { GitRepositoryService } from '@stainlex/repo';
import { BaselineCompileCheckService, type IScratchFile } from '@stainlex/surface';
import { ToolchainKind } from '@stainlex/writer-kit';
import { type Document, isMap, isScalar, parseDocument } from 'yaml';

import type { IAdaptableSpec } from './interfaces/i-adaptable-spec.js';
import type { IBuildRun } from './interfaces/i-build-run.js';
import type { ICliBuildReport } from './interfaces/i-cli-build-report.js';
import type { IGeneratedSdkModule } from './interfaces/i-generated-sdk-module.js';
import type { IParityReference } from './interfaces/i-parity-reference.js';
import type { IPinnedFile } from './interfaces/i-pinned-file.js';
import type { IRefuseCase } from './interfaces/i-refuse-case.js';
import type { ISpecAdaptation } from './interfaces/i-spec-adaptation.js';

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const parityDirectory = fileURLToPath(new URL('./', import.meta.url));
const cliPath = join(repositoryRoot, 'apps/cli/dist/main.js');
const nodeRequire = createRequire(import.meta.url);

/** How long one child process (a build, a compile) may run before its tree is killed. */
export const childTimeoutMs = 240_000;

/**
 * How long a timed-out child is given to stop before its tree is killed: longer than the CLI's own
 * grace, so a timed-out build can first kill the check commands it started (as the e2e suite does).
 */
const cliKillGraceMs = childProcessKillGraceMs * 5;

/** The cap on a child's kept output: the CLI's JSON report for one build is a few hundred KB at most. */
export const childOutputLimitChars = 2_000_000;

/** The project directory of the adapted build, below the reference's scratch directory. */
const adaptedProjectName = 'build';

/** The project directory of the compile case's SDK build, below the reference's scratch directory. */
const compileProjectName = 'compile';

/** The adapted spec's file name, shared by the adapted build and every refusal build. */
const adaptedSpecFileName = 'adapted-openapi.json';

/**
 * Says whether parsed JSON has the top level of a spec.
 *
 * @param value - the parsed spec.
 * @returns `true` when it has a `paths` mapping.
 */
function isAdaptableSpec(value: unknown): value is IAdaptableSpec {
  return (
    typeof value === 'object' &&
    value !== null &&
    'paths' in value &&
    typeof value.paths === 'object'
  );
}

/**
 * Keeps only the TypeScript target of a config, for the TS parity builds.
 *
 * @remarks
 * The full derivation also configures Python and Go (task 629), for their own parity runs. A TS
 * build's workspace file gives only `typescript` an output path, and the CLI refuses an enabled
 * target with none, so the other targets are dropped here. A config with no other target is
 * returned unchanged, byte for byte.
 *
 * @param configText - the config's text.
 * @returns the config with `typescript` its only target.
 */
export function toTypeScriptOnlyConfig(configText: string): string {
  const config = parseDocument(configText);
  const targets = config.get('targets');
  if (!isMap(targets)) {
    return configText;
  }
  const typeScriptTargets = targets.items.filter(
    ({ key }) => isScalar(key) && key.value === 'typescript',
  );
  if (typeScriptTargets.length === targets.items.length) {
    return configText;
  }
  targets.items = typeScriptTargets;
  return config.toString();
}

/**
 * Says whether parsed CLI output is a build report.
 *
 * @param value - the parsed stdout.
 * @returns `true` when it has the fields the cases read.
 */
function isCliBuildReport(value: unknown): value is ICliBuildReport {
  return (
    typeof value === 'object' &&
    value !== null &&
    'diagnostics' in value &&
    Array.isArray(value.diagnostics) &&
    'failedTargets' in value &&
    'error' in value
  );
}

/**
 * Says whether a loaded module is a generated SDK's entry point.
 *
 * @param value - what `require` returned.
 * @returns `true` when it exports a default class.
 */
function isGeneratedSdkModule(value: unknown): value is IGeneratedSdkModule {
  return (
    typeof value === 'object' &&
    value !== null &&
    'default' in value &&
    typeof value.default === 'function'
  );
}

/**
 * Parses the CLI's stdout as a build report.
 *
 * @param stdout - what the CLI printed with `--format json`.
 * @returns the report, or `null` when stdout is not one.
 */
export function parseBuildReport(stdout: string): ICliBuildReport | null {
  try {
    const parsed: unknown = JSON.parse(stdout);
    return isCliBuildReport(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The scratch copies one reference SDK's parity run builds from: the adapted spec and config, the
 * adapted build's project, and one project per refusal (parity gate plan §2, steps 1 and 2).
 *
 * @remarks
 * Everything lives under `test/parity/.tmp/<reference>`, which is git-ignored and recreated by
 * {@link prepare}. It is left in place after the run so a failure can be inspected. Builds run the
 * real CLI from `apps/cli/dist`, with no stubbed step: the generated tests run against Prism, as they
 * do for a user.
 */
export class ParityWorkspace {
  private readonly childProcessService = new ChildProcessService(new EnvService(), cliKillGraceMs);

  /** Runs the compile case's `tsc` in a scratch directory, the same service the baseline check uses. */
  private readonly baselineCompileCheck = new BaselineCompileCheckService(
    new GitRepositoryService(this.childProcessService, 'git'),
    this.childProcessService,
    { resolve: (): string => process.execPath },
    { timeoutMs: childTimeoutMs, outputLimitChars: childOutputLimitChars },
  );

  private readonly referenceDirectory: string;

  private readonly scratchDirectory: string;

  private adaptedConfig: Document | null = null;

  /**
   * The compile SDK build started since the last {@link prepare}, by config file name, so the compile
   * case and the surface diff case share one build.
   */
  private readonly compileBuilds = new Map<string, Promise<IBuildRun>>();

  /**
   * @param referenceName - the reference's folder under `test/parity`, for example `anthropic-0.85.0`.
   * @param reference - the pinned files in `test/parity/.cache`, with their SHA-256s.
   */
  constructor(
    referenceName: string,
    private readonly reference: IParityReference,
  ) {
    this.referenceDirectory = join(parityDirectory, referenceName);
    this.scratchDirectory = join(parityDirectory, '.tmp', referenceName);
  }

  /** The unadapted reference spec, as `pnpm parity:fetch` stored it. Prism serves this file. */
  get referenceSpecPath(): string {
    return join(parityDirectory, '.cache', this.reference.specCacheFile);
  }

  /** The adapted build's output directory: the generated SDK. */
  get generatedSdkPath(): string {
    return join(this.scratchDirectory, adaptedProjectName, 'out');
  }

  /** The generated SDK's resource files, which the surface cases read. */
  get generatedResourcesPath(): string {
    return join(this.generatedSdkPath, 'src', 'resources');
  }

  /** The compile case's SDK, built from its own config beside the adapted build. */
  get compileSdkPath(): string {
    return join(this.scratchDirectory, compileProjectName, 'out');
  }

  /** The files pinned from the reference SDK's repository (`reference.json` `tests`). */
  get pinnedTestFiles(): readonly IPinnedFile[] {
    return this.reference.tests.files;
  }

  /**
   * Reads the cached spec, refusing a missing one or one whose SHA-256 is not the pinned one.
   *
   * @returns the spec's bytes.
   * @throws Error naming `pnpm parity:fetch` when the spec is missing or does not match.
   */
  readReferenceSpec(): Buffer {
    return this.readPinnedFile(this.reference.specCacheFile, this.reference.specSha256);
  }

  /**
   * Reads the cached `api.md` of the reference SDK, refusing a missing or changed one.
   *
   * @returns its text.
   * @throws Error naming `pnpm parity:fetch` when it is missing or does not match.
   */
  readApiMd(): string {
    return this.readPinnedFile(this.reference.apiMdCacheFile, this.reference.apiMdSha256).toString(
      'utf8',
    );
  }

  /**
   * Reads one cached file of the reference SDK's repository, refusing a missing one or one whose
   * SHA-256 is not the pinned one.
   *
   * @param path - its repository path, as `reference.json` pins it.
   * @returns its bytes.
   * @throws Error naming `pnpm parity:fetch` when it is not pinned, missing or does not match.
   */
  readPinnedTestFile(path: string): Buffer {
    const pinned = this.reference.tests.files.find((file) => file.path === path);
    if (pinned === undefined) {
      throw new Error(`${path} is not pinned in reference.json; pin it with pnpm parity:fetch.`);
    }
    return this.readPinnedFile(join(this.reference.tests.cacheDirectory, path), pinned.sha256);
  }

  /**
   * Recreates the scratch directory and writes the adapted spec and the adapted build's project.
   *
   * @param adaptations - the adaptations due at the current milestone, in order.
   * @returns one line per node the adaptations changed, also written to `adaptation-log.txt`.
   * @throws Error when the spec or `api.md` is missing or does not match, or the spec has no `paths`.
   */
  prepare(adaptations: readonly ISpecAdaptation[]): string[] {
    this.readApiMd();
    const parsed: unknown = JSON.parse(this.readReferenceSpec().toString('utf8'));
    if (!isAdaptableSpec(parsed)) {
      throw new Error('The reference spec has no paths mapping.');
    }
    const config = parseDocument(
      readFileSync(join(this.referenceDirectory, 'stainless.yml'), 'utf8'),
    );
    const changes = adaptations.flatMap((adaptation) =>
      adaptation.apply({ spec: parsed, config }).map((change) => `${adaptation.name}: ${change}`),
    );
    rmSync(this.scratchDirectory, { recursive: true, force: true });
    mkdirSync(this.scratchDirectory, { recursive: true });
    writeFileSync(
      join(this.scratchDirectory, adaptedSpecFileName),
      `${JSON.stringify(parsed, null, 2)}\n`,
    );
    writeFileSync(join(this.scratchDirectory, 'adaptation-log.txt'), `${changes.join('\n')}\n`);
    this.adaptedConfig = config;
    this.compileBuilds.clear();
    this.writeProject(adaptedProjectName, config.toString());
    return changes;
  }

  /**
   * Builds the adapted project.
   *
   * @returns how the build ended.
   */
  buildAdapted(): Promise<IBuildRun> {
    return this.runBuild(adaptedProjectName);
  }

  /**
   * Builds one refusal's project: the adapted config with its `resources` replaced by the case's.
   *
   * @param refuseCase - the case.
   * @returns how the build ended.
   */
  buildRefusal(refuseCase: IRefuseCase): Promise<IBuildRun> {
    if (this.adaptedConfig === null) {
      throw new Error('prepare() must run before a refusal is built.');
    }
    const config = this.adaptedConfig.clone();
    config.set('resources', parseDocument(refuseCase.resourcesYaml).contents);
    const projectName = `refuse-${refuseCase.id}`;
    this.writeProject(projectName, config.toString());
    return this.runBuild(projectName);
  }

  /**
   * Builds the compile case's SDK from a config beside the reference's `stainless.yml`, with the
   * SDK's own tests skipped (its type-check still runs). A second call for the same config returns
   * the first build.
   *
   * @param configFileName - the config's file name, for example `compile.stainless.yml`.
   * @returns how the build ended.
   */
  buildCompileSdk(configFileName: string): Promise<IBuildRun> {
    if (this.adaptedConfig === null) {
      throw new Error('prepare() must run before the compile SDK is built.');
    }
    const started = this.compileBuilds.get(configFileName);
    if (started !== undefined) {
      return started;
    }
    this.writeProject(compileProjectName, this.readReferenceFile(configFileName));
    const build = this.runBuild(compileProjectName, ['--skip-tests']);
    this.compileBuilds.set(configFileName, build);
    return build;
  }

  /**
   * Reads a file beside the reference's `stainless.yml`, such as a derived config or a committed
   * expectation.
   *
   * @param fileName - the file's name.
   * @returns its text.
   */
  readReferenceFile(fileName: string): string {
    return readFileSync(join(this.referenceDirectory, fileName), 'utf8');
  }

  /**
   * Writes files into a fresh scratch directory and runs `tsc -p tsconfig.json --pretty false
   * --listFiles` there, with stainlex's TypeScript, through the baseline compile check's scratch
   * runner, which removes the directory afterwards. The file list lets the caller check where each
   * import was read from.
   *
   * @param files - the files to write, including the `tsconfig.json`.
   * @returns what `tsc` printed: the files it read and its error lines.
   * @throws Error when `tsc` timed out, did not start, or failed without printing an error line, so a
   *   crash is never read as zero errors.
   */
  async runTypeScriptCheck(files: readonly IScratchFile[]): Promise<string> {
    const { outcomes } = await this.baselineCompileCheck.runInScratch({
      seedDirectory: null,
      files,
      buildConfigFiles: null,
      commands: [
        {
          command: 'typescript/bin/tsc',
          toolchain: ToolchainKind.nodePackage,
          args: ['-p', 'tsconfig.json', '--pretty', 'false', '--listFiles'],
        },
      ],
    });
    const check = outcomes[0];
    if (check === undefined) {
      throw new Error('tsc did not run.');
    }
    const hasErrorLines = /(?:^|\): )error TS\d+:/m.test(check.output);
    if (check.timedOut || check.spawnError !== null || (check.exitCode !== 0 && !hasErrorLines)) {
      throw new Error(`tsc did not finish its check:\n${check.output.slice(-4_000)}`);
    }
    return check.output;
  }

  /**
   * Writes a file into the scratch directory, where it is kept after the run for inspection.
   *
   * @param fileName - its name.
   * @param content - its text.
   */
  writeScratchFile(fileName: string, content: string): void {
    writeFileSync(join(this.scratchDirectory, fileName), content);
  }

  /**
   * Compiles the generated SDK with its own `tsconfig.build.json`, using stainlex's TypeScript, and
   * loads its compiled entry point as a user's CommonJS code would.
   *
   * @returns the compiled entry point.
   * @throws Error when the compile fails or the entry point exports no client class.
   */
  async loadGeneratedSdk(): Promise<IGeneratedSdkModule> {
    const compiledPath = join(this.scratchDirectory, 'compiled');
    const compile = await this.childProcessService.run({
      command: process.execPath,
      args: [
        nodeRequire.resolve('typescript/bin/tsc'),
        '-p',
        join(this.generatedSdkPath, 'tsconfig.build.json'),
        '--outDir',
        compiledPath,
      ],
      cwd: this.generatedSdkPath,
      environment: {},
      timeoutMs: childTimeoutMs,
      outputLimitChars: childOutputLimitChars,
      isEnvironmentIsolated: false,
    });
    if (compile.exitCode !== 0) {
      throw new Error(`The generated SDK did not compile:\n${compile.output}`);
    }
    const loaded: unknown = nodeRequire(join(compiledPath, 'index.js'));
    if (!isGeneratedSdkModule(loaded)) {
      throw new Error('The generated SDK exports no default client class.');
    }
    return loaded;
  }

  /**
   * Stops every build or compile still running, with its whole process tree, as
   * `ChildProcessService` asks its owner to do; none is left behind when the run ends early.
   *
   * @returns once every child has exited.
   */
  stopChildProcesses(): Promise<void> {
    return this.childProcessService.stopAll();
  }

  /**
   * Reads one file `pnpm parity:fetch` stored, refusing a missing one or one whose SHA-256 is not the
   * pinned one.
   *
   * @param cacheFile - its file name in `test/parity/.cache`.
   * @param pinnedSha256 - the SHA-256 it must have.
   * @returns its bytes.
   * @throws Error naming `pnpm parity:fetch` when it is missing or does not match.
   */
  private readPinnedFile(cacheFile: string, pinnedSha256: string): Buffer {
    const cachePath = join(parityDirectory, '.cache', cacheFile);
    if (!existsSync(cachePath)) {
      throw new Error(
        `${cacheFile} is not cached at ${cachePath}. Run pnpm parity:fetch once (it needs the network); the parity run itself never fetches.`,
      );
    }
    const bytes = readFileSync(cachePath);
    const sha256 = createHash('sha256').update(bytes).digest('hex');
    if (sha256 !== pinnedSha256) {
      throw new Error(
        `The cached ${cacheFile} has SHA-256 ${sha256}, not the pinned ${pinnedSha256}. Delete it and run pnpm parity:fetch.`,
      );
    }
    return bytes;
  }

  /**
   * Writes a project directory: its config and a workspace file pointing at the shared adapted spec.
   *
   * @param projectName - the directory's name below the scratch directory.
   * @param configText - its `stainless.yml`.
   */
  private writeProject(projectName: string, configText: string): void {
    const projectPath = join(this.scratchDirectory, projectName);
    mkdirSync(join(projectPath, '.stainlex'), { recursive: true });
    writeFileSync(join(projectPath, 'stainlex.yml'), toTypeScriptOnlyConfig(configText));
    const workspaceFile = {
      openapi_spec: `../../${adaptedSpecFileName}`,
      stainless_config: '../stainlex.yml',
      targets: { typescript: { output_path: '../out' } },
    };
    writeFileSync(
      join(projectPath, '.stainlex', 'workspace.json'),
      `${JSON.stringify(workspaceFile)}\n`,
    );
  }

  /**
   * Runs `stainlex build --format json` in a project, through the built CLI under plain Node.
   *
   * @param projectName - the project's directory below the scratch directory.
   * @param extraArgs - further `build` options, such as `--skip-tests`.
   * @returns how the build ended.
   */
  private async runBuild(
    projectName: string,
    extraArgs: readonly string[] = [],
  ): Promise<IBuildRun> {
    const run = await this.childProcessService.run({
      command: process.execPath,
      args: [cliPath, 'build', '--format', 'json', ...extraArgs],
      cwd: join(this.scratchDirectory, projectName),
      environment: {},
      timeoutMs: childTimeoutMs,
      outputLimitChars: childOutputLimitChars,
      isEnvironmentIsolated: false,
    });
    // Kept beside the project, so a failure can be read in full after the run.
    writeFileSync(join(this.scratchDirectory, projectName, 'build-report.json'), run.stdout);
    return { exitCode: run.exitCode, report: parseBuildReport(run.stdout), output: run.output };
  }
}
