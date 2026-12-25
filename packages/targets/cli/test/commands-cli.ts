/**
 * Test support of the target-cli package (not shipped, not under `src/`): the CLI of the
 * `cli-commands` fixture, written, compiled and run beside its Go SDK on either surface. It lives
 * outside `src/` because a target's source may not import another target's writer, the core or the tools.
 */
import { execFile } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { createGoModule } from '@stainlex/target-go';
import { GoNamingService, GoSurface } from '@stainlex/target-go/naming';
import type { IOutputFile } from '@stainlex/writer-kit';

import { EnvService, ToolchainService } from '../../../core/src/index.js';
import { listUnformattedGoFiles } from '../../../../test/support/gofmt-check.mjs';
import { requireGoModuleCache } from '../../../../tools/seed-go-modules.mjs';
import { runGoOffline } from '../../go/test/go-process.js';
import { buildFixtureModel } from '../../python/test/fixture-model.js';
import { cliModuleRequirements } from '../src/constants/cli-module-requirements.constant.js';
import type { ICliWriteContext } from '../src/interfaces/i-cli-write-context.js';
import { CliCommandRenderer } from '../src/services/cli-command-renderer.service.js';
import { CliEntryPointService } from '../src/services/cli-entry-point.service.js';
import { CliFlagMapper } from '../src/services/cli-flag-mapper.service.js';
import { CliHandlerRenderer } from '../src/services/cli-handler-renderer.service.js';
import { CliResourceFileService } from '../src/services/cli-resource-file.service.js';
import { CliRootCommandService } from '../src/services/cli-root-command.service.js';
import { CliTestFileService } from '../src/services/cli-test-file.service.js';
import { CliTestValueService } from '../src/services/cli-test-value.service.js';
import { buildCliWriteContext } from '../src/test-support/cli-write-context.spec-support.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const packageRoot = fileURLToPath(new URL('../', import.meta.url));
const toolchain = new ToolchainService(new EnvService());

/**
 * The resources left out on each surface: `messages` until task 814 writes streaming methods, and on v1
 * `v2_only`, whose methods the v1 Go SDK refuses.
 */
const leftOutResources: Readonly<Record<GoSurface, readonly string[]>> = {
  [GoSurface.v1]: ['v2_only', 'messages'],
  [GoSurface.v2]: ['messages'],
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
  /** The Go files `gofmt` would change. */
  unformattedFiles: readonly string[];
  /** Runs it, with `input` piped, nothing by default. */
  run(args: readonly string[], input?: string): Promise<ICliRun>;
  /** Runs its generated Go tests against a server, and returns what `go test -v` prints. */
  runGeneratedTests(baseUrl: string): Promise<string>;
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
 * Writes the CLI's Go files, less its fixed runtime.
 *
 * @param context - what the CLI is written from.
 * @returns the root command, the entry point, the version, and the resource files with their tests.
 */
export function writeCliFiles(context: ICliWriteContext): IOutputFile[] {
  const modelNamingService = new ModelNamingService();
  const entryPointService = new CliEntryPointService();
  const cliResourceFileService = new CliResourceFileService(
    new CliFlagMapper(modelNamingService),
    new CliCommandRenderer(),
    new CliHandlerRenderer(new GoNamingService(modelNamingService)),
  );
  return [
    new CliRootCommandService().buildFile(context),
    entryPointService.buildMainFile(context),
    entryPointService.buildVersionFile(context),
    ...cliResourceFileService.buildFiles(context),
    ...new CliTestFileService(
      cliResourceFileService,
      new CliTestValueService(),
      modelNamingService,
    ).buildFiles(context),
  ];
}

/** Writes files under a directory. */
function writeTree(directory: string, files: readonly IOutputFile[]): void {
  for (const { content, path } of files) {
    mkdirSync(dirname(join(directory, path)), { recursive: true });
    writeFileSync(join(directory, path), content);
  }
}

/** The CLI's `go.mod`, with the Go SDK in its sibling folder. */
function renderGoMod({ modulePath, sdkModulePath }: ICliWriteContext['identity']): string {
  const requirements = cliModuleRequirements.map(({ path, version }) => `\t${path} ${version}`);
  return [
    `module ${modulePath}`,
    '',
    'go 1.24.4',
    '',
    'require (',
    `\t${sdkModulePath} v0.0.0`,
    ...requirements,
    ')',
    '',
    `replace ${sdkModulePath} => ../sdk`,
    '',
  ].join('\n');
}

/**
 * Writes a model's Go SDK as `build` does.
 *
 * @param model - the SDK model.
 * @returns its files.
 * @throws Error when the Go SDK refuses a shape.
 */
async function writeSdkFiles(model: ISdkModel): Promise<readonly IOutputFile[]> {
  const { goWriter } = createGoModule(new ModelNamingService());
  const { shapes } = goWriter.inspect(model);
  if (shapes.length > 0) {
    throw new Error(
      `the Go SDK refuses ${shapes.map(({ description }) => description).join('; ')}`,
    );
  }
  return goWriter.write(model, {
    generatorVersion: '0.0.0-spec',
    sdkJson: null,
    dependencyReleases: new Map(),
  });
}

/** Runs a compiled CLI once. */
function runBinary(binary: string, args: readonly string[], input: string): Promise<ICliRun> {
  return new Promise((resolve) => {
    const child = execFile(binary, args, { encoding: 'utf8' }, (error, stdout, stderr) => {
      resolve({ exitCode: Number(error?.code ?? 0), stdout, stderr });
    });
    child.stdin?.end(input);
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
  const sdkFiles = await writeSdkFiles(model);
  const context = buildCliWriteContext(model);
  const root = mkdtempSync(join(tmpdir(), 'stainlex-cli-commands-'));
  const directory = join(root, 'cli');
  writeTree(join(root, 'sdk'), sdkFiles);
  for (const source of ['runtime', 'test/runtime-stub']) {
    cpSync(join(packageRoot, source), directory, { recursive: true });
  }
  writeTree(directory, [
    ...writeCliFiles(context),
    { path: 'go.mod', content: renderGoMod(context.identity) },
  ]);
  const unformattedFiles = listUnformattedGoFiles(toolchain, directory);
  const binary = join(root, 'acme.exe');
  const moduleFlags = { GOFLAGS: '-mod=mod' };
  await runGoOffline(directory, ['vet', './cmd/...', './pkg/...'], moduleFlags);
  await runGoOffline(directory, ['build', '-o', binary, './cmd/acme'], moduleFlags);
  return {
    directory,
    unformattedFiles,
    run: (args, input = ''): Promise<ICliRun> => runBinary(binary, args, input),
    runGeneratedTests: (baseUrl): Promise<string> => {
      // Its output says which test failed, which the exit code alone does not.
      return runGoOffline(directory, ['test', '-count=1', '-v', './pkg/cmd'], {
        ...moduleFlags,
        TEST_API_BASE_URL: baseUrl,
        TEST_CLI_BINARY: binary,
      }).catch((error: unknown) => {
        const { stdout } = error as { stdout: string };
        throw new Error(`the generated tests failed: ${stdout}`, { cause: error });
      });
    },
    remove: (): void => {
      rmSync(root, { recursive: true, force: true });
    },
  };
}
