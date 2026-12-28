/**
 * Test support of the target-cli package (not shipped, not under `src/`): the CLI of the
 * `cli-commands` fixture, written, compiled and run beside its Go SDK on either surface. It lives
 * outside `src/` because a target's source may not import another target's writer, the core or the tools.
 */
import { execFile } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { createGoModule } from '@stainlex/target-go';
import { GoSurface } from '@stainlex/target-go/naming';
import type { IOutputFile, ISdkTargetWriter, ITargetWriterContext } from '@stainlex/writer-kit';

import { EnvService, ToolchainService } from '../../../core/src/index.js';
import { listUnformattedGoFiles } from '../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../tools/seed-go-modules.mjs';
import { runGoOffline } from '../../go/test/go-process.js';
import { buildFixtureModel } from '../../python/test/fixture-model.js';
import { createCliModule } from '../src/cli.module.js';
import {
  checkWorkspaceFileName,
  renderCheckWorkspace,
} from '../src/constants/cli-check-workspace.constant.js';
import { buildCliWriteContext } from '../src/test-support/cli-write-context.spec-support.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const toolchain = new ToolchainService(new EnvService());

/** The resources left out on each surface: those whose methods the v1 Go SDK refuses. */
const leftOutResources: Readonly<Record<GoSurface, readonly string[]>> = {
  [GoSurface.v1]: ['v2_only', 'messages'],
  [GoSurface.v2]: [],
};

/** How one run of the CLI ended. */
export interface ICliRun {
  /** Its exit code. */
  exitCode: number;
  /** What it printed. */
  stdout: string;
  /** What it said of an error. */
  stderr: string;
}

/** A compiled CLI. */
export interface ICompiledCli {
  /** The directory it was built in, for a test's own files. */
  directory: string;
  /** The program's path. */
  binary: string;
  /** The Go files `gofmt` would change. */
  unformattedFiles: readonly string[];
  /** Runs it, with `input` piped, nothing by default. */
  run(args: readonly string[], input?: string): Promise<ICliRun>;
  /** Runs its generated Go tests against a server, and returns what `go test -v` prints. */
  runGeneratedTests(baseUrl: string): Promise<string>;
  /** What `go mod tidy` would change in its `go.mod` and `go.sum`, with its Go SDK in the sibling folder. */
  findTidyDifference(): Promise<string>;
  /** Runs it on a terminal that never answers, on Linux, and returns what `go test -v` prints (ruling R55). */
  runOnSilentTerminal(): Promise<string>;
  /** Deletes it. */
  remove(): void;
}

/**
 * Builds the SDK model of the `cli-commands` fixture for one Go surface.
 *
 * @param surface - the surface its Go SDK is written with.
 * @returns the model, without the resources left out on the surface.
 */
export async function buildCommandsModel(surface: GoSurface): Promise<ISdkModel> {
  const model = await buildFixtureModel(join(repositoryRoot, 'test/fixtures/cli-commands'), [
    'go',
    'cli',
  ]);
  const isLeftOut = (name: string | undefined): boolean =>
    name !== undefined && leftOutResources[surface].includes(name);
  return {
    ...model,
    goTarget: model.goTarget && { ...model.goTarget, enableV2: surface === GoSurface.v2 },
    resources: model.resources.filter(({ name }) => !isLeftOut(name)),
    models: model.models.filter(({ resourcePath }) => !isLeftOut(resourcePath[0])),
  };
}

/**
 * Writes a model's SDK as `build` does.
 *
 * @param writer - the target's writer.
 * @param model - the SDK model.
 * @param dependencyReleases - what the Go SDK has released; nothing by default.
 * @returns its files.
 * @throws Error when the target refuses a shape.
 */
export async function writeTarget(
  writer: ISdkTargetWriter,
  model: ISdkModel,
  dependencyReleases: ITargetWriterContext['dependencyReleases'] = new Map(),
): Promise<readonly IOutputFile[]> {
  const { shapes } = writer.inspect(model);
  if (shapes.length > 0) {
    throw new Error(
      `${writer.target} refuses ${shapes.map(({ description }) => description).join('; ')}`,
    );
  }
  return writer.write(model, {
    generatorVersion: '0.0.0-spec',
    sdkJson: null,
    dependencyReleases,
  });
}

/**
 * Writes files under a directory.
 *
 * @param directory - the directory.
 * @param files - the files, by their path in it.
 */
export function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const { content, isExecutable, path } of files) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content, { mode: isExecutable === true ? 0o755 : 0o644 });
  }
}

/**
 * Writes a model's CLI and its Go SDK.
 *
 * @param model - the SDK model.
 * @param directory - the CLI's folder.
 * @param sdkDirectory - the Go SDK's folder.
 * @throws Error when either target refuses a shape.
 */
export async function writeCliSources(
  model: ISdkModel,
  directory: string,
  sdkDirectory: string,
): Promise<void> {
  const { goWriter } = createGoModule(new ModelNamingService());
  const { cliWriter } = createCliModule(new ModelNamingService());
  writeTree(sdkDirectory, await writeTarget(goWriter, model));
  writeTree(directory, await writeTarget(cliWriter, model));
}

/** Runs a compiled CLI once. */
function runBinary(binary: string, args: readonly string[], input: string): Promise<ICliRun> {
  return new Promise((resolve) => {
    const child = execFile(binary, args, { encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ exitCode: Number(error?.code ?? 0), stdout, stderr });
    });
    // A command that exits before reading its input is not a failure of this write.
    child.stdin?.on('error', () => undefined);
    child.stdin?.end(input);
  });
}

/**
 * What `go mod tidy` would change in a CLI, with its Go SDK in the sibling folder.
 *
 * @param root - the folder that holds both.
 * @param sdkModulePath - the Go SDK's module path.
 * @returns the difference, an empty text for none.
 */
function findTidyDifference(root: string, sdkModulePath: string): Promise<string> {
  const directory = join(root, 'cli');
  const goMod = readFileSync(join(directory, 'go.mod'), 'utf8');
  writeFileSync(join(root, 'tidy.go.mod'), `${goMod}\nreplace ${sdkModulePath} => ../sdk\n`);
  copyFileSync(join(directory, 'go.sum'), join(root, 'tidy.go.sum'));
  return runGoOffline(directory, ['mod', 'tidy', '-diff', '-modfile=../tidy.go.mod'], {
    GOWORK: 'off',
  });
}

/**
 * Writes the CLI and its Go SDK, vets and builds the CLI, offline.
 *
 * @param model - the SDK model.
 * @returns the compiled CLI.
 * @throws Error when the Go SDK refuses a shape, or a Go command fails.
 */
export async function compileCli(model: ISdkModel): Promise<ICompiledCli> {
  requireGoModuleCache(repositoryRoot);
  const root = mkdtempSync(join(tmpdir(), 'stainlex-cli-commands-'));
  const directory = join(root, 'cli');
  await writeCliSources(model, directory, join(root, 'sdk'));
  // The Go SDK is not published, so a workspace outside the CLI gives it; the CLI's go.mod stays as written.
  const workspacePath = join(root, checkWorkspaceFileName);
  const { identity } = buildCliWriteContext(model);
  writeFileSync(workspacePath, renderCheckWorkspace(identity, directory, join(root, 'sdk')));
  const environment = { GOFLAGS: '-mod=readonly', GOWORK: workspacePath };
  const binary = join(root, 'acme.exe');
  await runGoOffline(directory, ['vet', './...'], environment);
  await runGoOffline(
    directory,
    ['build', '-o', binary, `./cmd/${identity.binaryName}`],
    environment,
  );
  return {
    directory,
    binary,
    unformattedFiles: listUnformattedGoFiles(toolchain, directory),
    run: (args, input = ''): Promise<ICliRun> => runBinary(binary, args, input),
    runGeneratedTests: (baseUrl): Promise<string> => {
      // Its output says which test failed, which the exit code alone does not.
      return runGoOffline(directory, ['test', '-count=1', '-v', './pkg/cmd'], {
        ...environment,
        TEST_API_BASE_URL: baseUrl,
      }).catch((error: unknown) => {
        const { stdout } = error as { stdout: string };
        throw new Error(`the generated tests failed: ${stdout}`, { cause: error });
      });
    },
    findTidyDifference: (): Promise<string> => findTidyDifference(root, identity.sdkModulePath),
    runOnSilentTerminal: (): Promise<string> => {
      const testDirectory = join(directory, 'internal/terminaltest');
      mkdirSync(testDirectory);
      for (const path of [
        'startup-probe/terminal_linux_test.go',
        'cli-terminal/cli_linux_test.go',
      ]) {
        copyFileSync(join(packageRoot, 'test', path), join(testDirectory, basename(path)));
      }
      return runGoOffline(directory, ['test', '-count=1', '-v', './internal/terminaltest'], {
        ...environment,
        CLI_PROGRAM: binary,
      });
    },
    remove: (): void => {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
