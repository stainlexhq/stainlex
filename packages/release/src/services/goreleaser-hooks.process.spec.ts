import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import {
  goTarget,
  type IOutputFile,
  type IProcessRunner,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { goColdBuildTimeoutMs } from '../../../../test/support/go-build-limit.mjs';
import { addGoModuleFromTag } from '../../../../test/support/go-proxy-from-tag.mjs';
import { runGit, runTool } from '../../../../test/support/registry-tool-runner.mjs';
import { planGoSeed, requireGoModuleCache } from '../../../../tools/seed-go-modules.mjs';
import {
  childProcessKillGraceMs,
  ChildProcessService,
  EnvService,
  ToolchainService,
} from '../../../core/src/index.js';
import { createCliModule } from '../../../targets/cli/src/cli.module.js';
import { buildCliWriteContext } from '../../../targets/cli/src/test-support/cli-write-context.spec-support.js';
import {
  buildCommandsModel,
  writeTarget,
  writeTree,
} from '../../../targets/cli/test/commands-cli.js';
import { createGoModule } from '../../../targets/go/src/index.js';
import { GoSurface } from '../../../targets/go/src/naming.js';
import { CliDependencyBumpService } from './cli-dependency-bump.service.js';
import { GoModuleFilesService } from './go-module-files.service.js';
import { GoModuleUpgradeService } from './go-module-upgrade.service.js';
import { GoreleaserRegistryPublisher } from './goreleaser.registry-publisher.js';
import { VersionRulesService } from './version-rules.service.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const toolchain = new ToolchainService(new EnvService());
const identityFlags = ['-c', 'user.name=test', '-c', 'user.email=a@b.test'];

/** The Go SDK's first release, and the CLI's. */
const sdkTag = 'v1.0.0';
const cliTag = 'v2.0.0';

/**
 * The release of the CLI as GoReleaser starts it (M10 task 834): the before-hooks of the written `.goreleaser.yml`, run as
 * written on the CLI a release pull request gives. The Go SDK and the CLI come from a module proxy on disk, their
 * third-party modules from the seeded cache, and nothing from the network.
 */
describe('the release of a generated CLI, offline', () => {
  const moduleFiles = new GoModuleFilesService();
  let root = '';
  let cliDirectory = '';
  let model: ISdkModel;
  let goEnvironment: Record<string, string> = {};
  let hooks: readonly string[] = [];
  let binaryName = '';
  let cliModulePath = '';

  beforeAll(async () => {
    requireGoModuleCache(repositoryRoot);
    root = mkdtempSync(join(tmpdir(), 'stainlex-cli-release-'));
    cliDirectory = join(root, 'cli');
    const seededProxy = join(
      planGoSeed(repositoryRoot).offlineEnv.GOMODCACHE ?? '',
      'cache/download',
    );
    goEnvironment = {
      GOPROXY: [join(root, 'goproxy'), seededProxy]
        .map((path) => pathToFileURL(path).href)
        .join(','),
      GOSUMDB: 'off',
      GOFLAGS: '-mod=readonly -modcacherw',
      GOMODCACHE: join(root, 'gomodcache'),
      GOTOOLCHAIN: 'local',
      GOWORK: 'off',
    };
    model = await buildCommandsModel(GoSurface.v2);
    const { identity } = buildCliWriteContext(model);
    ({ binaryName } = identity);
    const naming = new ModelNamingService();
    const sdkFiles = await writeTarget(createGoModule(naming).goWriter, model);
    await publishByTag('sdk', sdkFiles, identity.sdkModulePath, sdkTag);

    const files = await releaseCli(identity.sdkModulePath, identity.modulePath);
    cliModulePath = moduleFiles.readModulePath(readContent(files, 'go.mod')) ?? '';
    await publishByTag('cli', files, cliModulePath, cliTag);
    ({ hooks } = (
      parse(readContent(files, '.goreleaser.yml')) as { before: { hooks: string[] } }
    ).before);
  }, goColdBuildTimeoutMs);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /** Commits files, tags them, and puts the tag on the module proxy. */
  async function publishByTag(
    folder: string,
    files: readonly IOutputFile[],
    modulePath: string,
    tag: string,
  ): Promise<void> {
    const directory = join(root, folder);
    mkdirSync(directory);
    writeTree(directory, files);
    await runGit(directory, ['init', '-q', '-b', 'main']);
    await runGit(directory, ['add', '-A']);
    await runGit(directory, [...identityFlags, 'commit', '-q', '-m', 'release']);
    await runGit(directory, [...identityFlags, 'tag', tag]);
    await addGoModuleFromTag(join(root, 'goproxy'), {
      repositoryDirectory: directory,
      modulePath,
      tag,
    });
  }

  /** The CLI's files as its release pull request has them: raised to the SDK's release, at its own version 2. */
  async function releaseCli(sdkPath: string, ownPath: string): Promise<readonly IOutputFile[]> {
    const naming = new ModelNamingService();
    const written = [
      ...(await writeTarget(createCliModule(naming).cliWriter, model)),
      ...new GoreleaserRegistryPublisher().listFiles(model),
    ];
    const childProcessService = new ChildProcessService(new EnvService(), childProcessKillGraceMs);
    const runner: IProcessRunner = {
      run: (request) =>
        childProcessService.run({
          ...request,
          environment: { ...request.environment, ...goEnvironment },
        }),
    };
    const bump = await new CliDependencyBumpService(
      moduleFiles,
      new GoModuleUpgradeService(
        toolchain,
        runner,
        { now: (): Date => new Date(0) },
        {
          wait: (): Promise<void> => Promise.reject(new Error('the proxy has the tag')),
          report: (): void => undefined,
        },
      ),
      new VersionRulesService(),
    ).planBump({
      goMod: readContent(written, 'go.mod'),
      goSum: readContent(written, 'go.sum'),
      release: { path: sdkPath, version: sdkTag },
      copyCli: (directory) => {
        writeTree(directory, written);
        return Promise.resolve();
      },
    });
    const bumped = replaceFiles(written, bump.files);
    return replaceFiles(bumped, moduleFiles.moveModule(bumped, ownPath, `${ownPath}/v2`));
  }

  /** Runs one command line as GoReleaser does a hook, with the time a cold build needs. */
  async function runHook(hook: string): Promise<string> {
    const { exitCode, output } = await new ChildProcessService(
      new EnvService(),
      childProcessKillGraceMs,
    ).run({
      command: 'bash',
      args: ['-c', hook],
      cwd: cliDirectory,
      environment: goEnvironment,
      timeoutMs: goColdBuildTimeoutMs,
      outputLimitChars: 100_000,
      isEnvironmentIsolated: false,
    });
    return exitCode === 0 ? '' : output;
  }

  function readContent(files: readonly IOutputFile[], path: string): string {
    return files.find((file) => file.path === path)?.content ?? '';
  }

  function replaceFiles(
    files: readonly IOutputFile[],
    changed: readonly IOutputFile[],
  ): IOutputFile[] {
    return files.map((file) => changed.find(({ path }) => path === file.path) ?? file);
  }

  it(
    'runs every goreleaser before-hook with a whole go.sum',
    async () => {
      expect(hooks.filter((hook) => hook.includes('@completion'))).toHaveLength(4);
      expect(hooks.at(-1)).toContain('@manpages');

      for (const hook of hooks) {
        expect(await runHook(hook), hook).toBe('');
      }

      for (const extension of ['bash', 'zsh', 'fish', 'ps1']) {
        const script = readFileSync(
          join(cliDirectory, `completions/${binaryName}.${extension}`),
          'utf8',
        );
        expect(script).toContain('__complete');
      }
      expect(existsSync(join(cliDirectory, `man/man1/${binaryName}.1.gz`))).toBe(true);
      const { stdout } = await runGit(cliDirectory, ['status', '--porcelain']);
      expect(stdout.trim().split('\n')).toEqual(['?? completions/']);
    },
    goColdBuildTimeoutMs,
  );

  it(
    'fails a before-hook when go.sum lacks the lines of the Go SDK',
    async () => {
      const goSumPath = join(cliDirectory, 'go.sum');
      const whole = readFileSync(goSumPath, 'utf8');
      const sdkPath = buildCliWriteContext(model).identity.sdkModulePath;
      const isSdkLine = (line: string): boolean => line.startsWith(`${sdkPath} `);
      expect(whole.split('\n').filter(isSdkLine)).toHaveLength(2);
      writeFileSync(
        goSumPath,
        whole
          .split('\n')
          .filter((line) => !isSdkLine(line))
          .join('\n'),
      );
      try {
        expect(await runHook(hooks.at(-1) ?? '')).toMatch(/missing go\.sum entry/u);
      } finally {
        writeFileSync(goSumPath, whole);
      }
    },
    goColdBuildTimeoutMs,
  );

  it(
    'installs the published CLI by the command its README gives',
    async () => {
      const readmeCommand = `${cliModulePath}/cmd/${binaryName}@latest`;
      const consumer = join(root, 'consumer');
      mkdirSync(consumer);
      await runTool(toolchain.resolve(ToolchainKind.go), ['install', readmeCommand], {
        cwd: consumer,
        environment: { ...goEnvironment, GOFLAGS: '-modcacherw', GOBIN: join(root, 'bin') },
      });

      expect(cliModulePath).toMatch(/\/v2$/u);
      const isInstalled = [binaryName, `${binaryName}.exe`].some((name) =>
        existsSync(join(root, 'bin', name)),
      );
      expect(isInstalled).toBe(true);
    },
    goColdBuildTimeoutMs,
  );

  it('writes the same CLI when build knows its version and the SDK release (R42)', async () => {
    const released = await releasedByBuild();

    for (const path of ['go.mod', 'go.sum', `cmd/${binaryName}/main.go`, 'pkg/cmd/cmd.go']) {
      expect(readContent(released, path), path).toBe(
        readFileSync(join(cliDirectory, path), 'utf8'),
      );
    }
  });

  /** What `build --integrate` writes for the released CLI: its version and the SDK's, read from its repository. */
  async function releasedByBuild(): Promise<readonly IOutputFile[]> {
    if (model.cliTarget === null) {
      throw new Error('the fixture has no targets.cli');
    }
    const sdkPath = buildCliWriteContext(model).identity.sdkModulePath;
    const goSum = readFileSync(join(cliDirectory, 'go.sum'), 'utf8');
    const goSumLines = moduleFiles.listSumLines(goSum, { path: sdkPath, version: sdkTag });
    return writeTarget(
      createCliModule(new ModelNamingService()).cliWriter,
      { ...model, cliTarget: { ...model.cliTarget, releasedVersion: cliTag.slice(1) } },
      new Map([[goTarget, { version: sdkTag, goSumLines }]]),
    );
  }
});
