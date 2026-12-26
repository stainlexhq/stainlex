import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import {
  type IChildProcessOutcome,
  type IChildProcessRequest,
  isSdkTargetWriter,
  type IToolchain,
  type ITargetWriter,
  TargetReleaseState,
  TargetWriterRegistryService,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { buildFixtureModel } from '../../../targets/python/test/fixture-model.js';
import { externalToolchains } from '../constants/external-toolchains.constant.js';
import { notTypeCheckedOutcome } from '../constants/integrated-tree-check-commands.constant.js';
import {
  silentCheckEnvironmentListener,
  pyrightEntryPath,
} from '../constants/python-check-environment.constant.js';
import { CheckEnvironmentUnavailableException } from '../exceptions/check-environment-unavailable.exception.js';
import { CheckCommandUnavailableException } from '../exceptions/check-command-unavailable.exception.js';
import { MissingTargetWriterException } from '../exceptions/missing-target-writer.exception.js';
import { ToolchainNotFoundException } from '../exceptions/toolchain-not-found.exception.js';
import { createTargetModules } from '../target-build.wiring.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { IntegratedTreeCheckService } from './integrated-tree-check.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ToolchainService } from './toolchain.service.js';

/**
 * Records every child it is asked to run and answers with one scripted ending.
 */
class ScriptedChildProcessService extends ChildProcessService {
  readonly requests: IChildProcessRequest[] = [];

  /** The text of the `go.work` each child ran in, which is gone once the check ends. */
  readonly workspaces: string[] = [];

  /** The ending every child gets. */
  ending: Partial<IChildProcessOutcome> = {};

  constructor() {
    super(new EnvService(), 1_000);
  }

  override run(request: IChildProcessRequest): Promise<IChildProcessOutcome> {
    this.requests.push(request);
    const { GOWORK: workspacePath = '' } = request.environment;
    if (existsSync(workspacePath)) {
      this.workspaces.push(readFileSync(workspacePath, 'utf8'));
    }
    return Promise.resolve({
      exitCode: 0,
      signal: null,
      timedOut: false,
      spawnError: null,
      stdout: '',
      stderr: '',
      output: '',
      outputHead: '',
      outputChars: 0,
      isOutputCut: false,
      ...this.ending,
    });
  }
}

/**
 * A toolchain whose every kind resolves to a fake path, but for the kinds named missing.
 *
 * @param missing - the kinds that are not on the machine.
 * @returns the toolchain.
 */
function toolchainWithout(...missing: ToolchainKind[]): IToolchain {
  return {
    resolve: (kind): string => {
      if (kind === ToolchainKind.nodePackage) {
        return process.execPath;
      }
      if (missing.includes(kind) || kind === ToolchainKind.builtBinary) {
        throw new ToolchainNotFoundException(externalToolchains[ToolchainKind.go]);
      }
      return `/opt/${kind}/bin/${kind}`;
    },
  };
}

/**
 * The pinned pyright the check environment service resolves, as a fake that answers one path.
 *
 * @param path - the pyright it finds.
 * @returns the service.
 */
function pinnedPyright(path: string): Pick<PythonCheckEnvironmentService, 'ensurePyright'> {
  return { ensurePyright: () => Promise.resolve(path) };
}

/** A pinned pyright that is neither installed nor installable: npm is not on the machine. */
const pyrightNotFound: Pick<PythonCheckEnvironmentService, 'ensurePyright'> = {
  ensurePyright: () =>
    Promise.reject(new ToolchainNotFoundException(externalToolchains[ToolchainKind.npm])),
};

/** The real writers, as `build` registers them: TypeScript, Python and Go. */
const { writers } = createTargetModules(new ModelNamingService());

/** A spec and config with a CLI target. */
const cliFixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/cli-commands', import.meta.url),
);

/** The acme SDK model, which the TypeScript writer's check-only configs are built from. */
let model: ISdkModel;
let treeDirectory: string;
let children: ScriptedChildProcessService;

/**
 * Builds the service over the scripted children, the real writers and a toolchain.
 *
 * @param toolchain - the toolchain both the runner and the service resolve with.
 * @returns the service.
 */
function createService(
  toolchain: IToolchain,
  pyright: Pick<PythonCheckEnvironmentService, 'ensurePyright'> = pinnedPyright(
    '/opt/pyright/bin/pyright',
  ),
): IntegratedTreeCheckService {
  const runner = new CheckCommandRunnerService(
    new TargetWriterRegistryService(writers),
    children,
    toolchain,
    5_000,
  );
  return new IntegratedTreeCheckService(
    writers.filter(isSdkTargetWriter),
    runner,
    toolchain,
    pyright,
  );
}

describe('IntegratedTreeCheckService (task 570-V)', () => {
  beforeAll(async () => {
    model = await buildAcmeSdkModel();
  });

  beforeEach(() => {
    treeDirectory = mkdtempSync(join(tmpdir(), 'stainlex-vet-tree-spec-'));
    children = new ScriptedChildProcessService();
  });

  afterEach(() => {
    rmSync(treeDirectory, { recursive: true, force: true });
  });

  it('vets Go with go vet in the tree, offline and on the pinned platform', async () => {
    const check = createService(toolchainWithout()).bindModel(
      model,
      false,
      new DiagnosticCollector(diagnosticCatalogue),
    );

    const outcome = await check.check({ target: 'go', treeDirectory });

    expect(outcome).toEqual({
      isPassed: true,
      command: 'go vet ./...',
      outputExcerpt: '',
      flaggedPaths: [],
      errors: [],
      unresolvedModuleErrors: [],
      isUnresolvedImportCascading: false,
      isCheckedAgainstDependency: false,
      treeModuleNames: [],
    });
    const [request] = children.requests;
    expect(request).toMatchObject({
      command: '/opt/go/bin/go',
      args: ['vet', './...'],
      cwd: treeDirectory,
    });
    expect(request?.environment).toMatchObject({
      GOFLAGS: '',
      GOENV: 'off',
      GOOS: 'linux',
      GOARCH: 'amd64',
      GOPROXY: 'off',
    });
  });

  it('vets a CLI in its tree, in the workspace that gives it the Go SDK of the same run (M10 task 835)', async () => {
    const cliModel = await buildFixtureModel(cliFixtureDirectory, ['go', 'cli']);
    const goSdkPath = join(treeDirectory, 'go-sdk');
    children.ending = {
      exitCode: 1,
      output: 'pkg/cmd/custom.go:12:3: client.Accounts.Get undefined\n',
    };
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const resolveGoSdk = (dependency: string): string =>
      dependency === 'go' ? goSdkPath : 'no other target';

    const outcome = await createService(toolchainWithout())
      .bindModel(cliModel, false, collector, resolveGoSdk)
      .check({ target: 'cli', treeDirectory });

    const [request] = children.requests;
    expect(request).toMatchObject({ args: ['vet', './...'], cwd: treeDirectory });
    const workspacePath = request?.environment.GOWORK ?? '';
    expect(basename(workspacePath)).toBe('go.work');
    expect(children.workspaces).toEqual([expect.stringContaining(JSON.stringify(goSdkPath))]);
    // The scratch folder is gone, and the errors are read as the tree's own.
    expect(existsSync(workspacePath)).toBe(false);
    expect(outcome).toMatchObject({
      isPassed: false,
      command: 'go vet ./...',
      flaggedPaths: ['pkg/cmd/custom.go'],
      errors: ['pkg/cmd/custom.go: client.Accounts.Get undefined'],
      isCheckedAgainstDependency: true,
    });
  });

  it("vets TypeScript with its writer's tsc --noEmit, from the check-only configs, removed afterwards", async () => {
    const outcome = await createService(toolchainWithout()).check(model, {
      target: 'typescript',
      treeDirectory,
    });

    expect(outcome.command).toBe('typescript/bin/tsc --noEmit -p tsconfig.json');
    expect(outcome.isUnresolvedImportCascading).toBe(false);
    const [request] = children.requests;
    expect(request?.command).toBe(process.execPath);
    expect(request?.args.slice(1)).toEqual(['--noEmit', '-p', 'tsconfig.json']);
    expect(request?.cwd).not.toBe(treeDirectory);
    expect(existsSync(request?.cwd ?? treeDirectory)).toBe(false);
  });

  it("vets Python with pyright on the toolchain's Python when it is seeded, else with mypy", async () => {
    const pyright = await createService(toolchainWithout()).check(model, {
      target: 'python',
      treeDirectory,
    });
    const mypy = await createService(toolchainWithout(), pyrightNotFound).check(model, {
      target: 'python',
      treeDirectory,
    });

    expect(children.requests.map(({ command, args }) => [command, ...args])).toEqual([
      ['/opt/pyright/bin/pyright', '--pythonpath', '/opt/python/bin/python'],
      ['/opt/python/bin/python', '-m', 'mypy', '.'],
    ]);
    expect(pyright.command).toBe('pyright --pythonpath /opt/python/bin/python');
    expect([pyright.isUnresolvedImportCascading, mypy.isUnresolvedImportCascading]).toEqual([
      true,
      true,
    ]);
  });

  it("lists a Python tree's top-level modules, at its root and under src/, and none for Go (fix round 1)", async () => {
    mkdirSync(join(treeDirectory, 'src', 'acme'), { recursive: true });
    mkdirSync(join(treeDirectory, 'tests'));
    writeFileSync(join(treeDirectory, 'src', 'acme', '__init__.py'), '');
    writeFileSync(join(treeDirectory, 'noxfile.py'), '');
    writeFileSync(join(treeDirectory, 'README.md'), '');
    const service = createService(toolchainWithout());

    const python = await service.check(model, { target: 'python', treeDirectory });
    const go = await service.check(model, { target: 'go', treeDirectory });

    expect(python.treeModuleNames).toEqual(['acme', 'noxfile', 'src', 'tests']);
    expect(go.treeModuleNames).toEqual([]);
  });

  it('vets with mypy, once warned, when the pinned pyright cannot be installed online (Q5)', async () => {
    const installFailed: Pick<PythonCheckEnvironmentService, 'ensurePyright'> = {
      ensurePyright: vi.fn(() =>
        Promise.reject(
          new CheckEnvironmentUnavailableException('npm install exited with code 1', false),
        ),
      ),
    };
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const check = createService(toolchainWithout(), installFailed).bindModel(
      model,
      false,
      collector,
    );

    const parent = await check.check({ target: 'python', treeDirectory });
    const merged = await check.check({ target: 'python', treeDirectory });

    expect([parent.command, merged.command]).toEqual(['mypy -m mypy .', 'mypy -m mypy .']);
    expect(installFailed.ensurePyright).toHaveBeenCalledTimes(1);
    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Toolchain/EnvironmentUnavailable',
        severity: DiagnosticSeverity.warning,
        target: 'python',
      }),
    ]);
  });

  it('runs no Python check when no Python toolchain resolves, pyright and mypy both needing one', async () => {
    const check = createService(toolchainWithout(ToolchainKind.python)).check(model, {
      target: 'python',
      treeDirectory,
    });

    await expect(check).rejects.toBeInstanceOf(ToolchainNotFoundException);
    expect(children.requests).toEqual([]);
  });

  it('passes a target with no language profile with nothing run, as build --integrate registers it (M20 task 1543)', async () => {
    const siteWriter: ITargetWriter = {
      target: 'site-stub',
      releaseState: TargetReleaseState.preview,
      resolveCheckCommands: () => [],
      ownedPaths: ['src/stainlex/'],
      isSdkJsonNeeded: () => true,
      inspect: () => ({ shapes: [], warnings: [] }),
      write: () => Promise.resolve([]),
    };
    const toolchain = toolchainWithout();
    const service = new IntegratedTreeCheckService(
      [...writers, siteWriter],
      new CheckCommandRunnerService(
        new TargetWriterRegistryService([...writers, siteWriter]),
        children,
        toolchain,
        5_000,
      ),
      toolchain,
      pinnedPyright('/opt/pyright/bin/pyright'),
    );

    const outcome = await service.check(model, { target: 'site-stub', treeDirectory });

    expect(outcome).toEqual(notTypeCheckedOutcome);
    expect(children.requests).toEqual([]);
  });

  it('runs a seeded pyright, an index.js, on Node', async () => {
    const seeded: IToolchain = { resolve: () => process.execPath };

    await createService(seeded, pinnedPyright('/seed/pyright/index.js')).check(model, {
      target: 'python',
      treeDirectory,
    });

    expect(children.requests[0]).toMatchObject({
      command: process.execPath,
      args: ['/seed/pyright/index.js', '--pythonpath', process.execPath],
    });
  });

  describe('with the real pinned pyright resolution and no STAINLEX_TOOLCHAIN_PYRIGHT', () => {
    let cacheDirectory: string;

    /** The service over the real toolchain and pyright resolution, whose cache is the temporary one. */
    function createPinnedService(): IntegratedTreeCheckService {
      const toolchain = new ToolchainService(new EnvService());
      const environments = new PythonCheckEnvironmentService({
        processRunner: children,
        toolchainService: toolchain,
        cacheDirectory,
        timeoutMs: 1_000,
        listener: silentCheckEnvironmentListener,
      });
      return createService(toolchain, environments);
    }

    beforeEach(() => {
      cacheDirectory = join(treeDirectory, 'cache');
      vi.stubEnv('STAINLEX_CACHE_DIR', cacheDirectory);
      vi.stubEnv('STAINLEX_TOOLCHAIN_PYRIGHT', '');
      // Any executable file stands for the toolchain's Python: the scripted runner never starts it.
      vi.stubEnv('STAINLEX_TOOLCHAIN_PYTHON', process.execPath);
    });

    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('vets with the pinned pyright installed in the user cache', async () => {
      const pyrightDirectory = new ToolchainService(
        new EnvService(),
      ).resolvePinnedPyrightDirectory();
      mkdirSync(join(pyrightDirectory, 'node_modules', 'pyright'), { recursive: true });
      writeFileSync(join(pyrightDirectory, pyrightEntryPath), '// pyright');

      await createPinnedService().check(model, { target: 'python', treeDirectory });

      expect(children.requests[0]).toMatchObject({
        command: process.execPath,
        args: [join(pyrightDirectory, pyrightEntryPath), '--pythonpath', process.execPath],
      });
    });

    it('refuses to install the pinned pyright when the run is offline and it is not cached', async () => {
      const check = createPinnedService()
        .bindModel(model, true, new DiagnosticCollector(diagnosticCatalogue))
        .check({
          target: 'python',
          treeDirectory,
        });

      await expect(check).rejects.toBeInstanceOf(CheckEnvironmentUnavailableException);
      expect(children.requests).toEqual([]);
    });
  });

  it('flags the tree files every checker names, relative or absolute, and nothing outside the tree', async () => {
    children.ending = {
      exitCode: 1,
      output: [
        `${join(treeDirectory, 'src', 'acme', 'client.py')}:4:1 - error: "x" is not defined`,
        'src/acme/_models.py:9: error: Name "y" is not defined  [name-defined]',
        `${join(treeDirectory, '..', 'outside.pyi')}:1:1 - error: outside the tree`,
        'src/acme/_models.py:12: error: repeated',
      ].join('\n'),
    };

    const outcome = await createService(toolchainWithout()).check(model, {
      target: 'python',
      treeDirectory,
    });

    expect(outcome.flaggedPaths).toEqual(['src/acme/_models.py', 'src/acme/client.py']);
  });

  it('reads each error without its position, and sets unresolved-module errors apart (G2)', async () => {
    children.ending = {
      exitCode: 1,
      output: [
        `src/lib/ws.ts(3,20): error TS2307: Cannot find module 'ws' or its corresponding type declarations.`,
        '  The module was not found.',
        "src/lib/dock.ts(1,1): error TS7016: Could not find a declaration file for module 'dockerode'.",
        'src/client.ts(9,4): error TS2724: no exported member listAccounts.',
        'src/client.ts(40,4): error TS2724: no exported member listAccounts.',
        `${join(treeDirectory, 'src', 'acme', 'a.py')}:4:1 - error: Import "x" could not be resolved (reportMissingImports)`,
        'src/acme/a.py:5:1 - warning: unused (reportUnusedImport)',
        'src/acme/b.py:9: error: Cannot find implementation or library stub for module named "y"  [import-not-found]',
      ].join('\n'),
    };

    const outcome = await createService(toolchainWithout()).check(model, {
      target: 'python',
      treeDirectory,
    });

    expect(outcome.errors).toEqual([
      'src/client.ts: error TS2724: no exported member listAccounts.',
      'src/client.ts: error TS2724: no exported member listAccounts.',
    ]);
    expect(outcome.unresolvedModuleErrors).toEqual([
      'src/acme/a.py: error: Import "x" could not be resolved (reportMissingImports)',
      'src/acme/b.py: error: Cannot find implementation or library stub for module named "y"  [import-not-found]',
      "src/lib/dock.ts: error TS7016: Could not find a declaration file for module 'dockerode'.",
      "src/lib/ws.ts: error TS2307: Cannot find module 'ws' or its corresponding type declarations.",
    ]);
  });

  it("sets go's unresolved third-party packages apart and keeps a missing package of the tree's own module (G2)", async () => {
    writeFileSync(join(treeDirectory, 'go.mod'), 'module example.com/sdk\n\ngo 1.22\n');
    children.ending = {
      exitCode: 1,
      output: [
        'a.go:4:3: no required module provides package example.com/sdk/lib/gone; to add it:',
        '\tgo get example.com/sdk/lib/gone',
        'a.go:3:3: no required module provides package github.com/tidwall/gjson; to add it:',
        '\tgo get github.com/tidwall/gjson',
        'lib/b.go:5:2: cannot find module providing package github.com/gorilla/websocket: module lookup disabled by GOPROXY=off',
        'lib/b.go:6:2: cannot find module providing package example.com/sdk/internal/gone: module lookup disabled by GOPROXY=off',
        'lib/c.go:7:2: missing go.sum entry for module providing package github.com/google/go-containerregistry/pkg/name (imported by example.com/sdk/lib); to add:',
        'lib/d.go:8:2: no required module provides package example.com/sdkextra/pkg; to add it:',
      ].join('\n'),
    };

    const outcome = await createService(toolchainWithout()).check(model, {
      target: 'go',
      treeDirectory,
    });

    expect(outcome.isUnresolvedImportCascading).toBe(false);
    expect(outcome.errors).toEqual([
      'a.go: no required module provides package example.com/sdk/lib/gone; to add it:',
      'lib/b.go: cannot find module providing package example.com/sdk/internal/gone: module lookup disabled by GOPROXY=off',
    ]);
    expect(outcome.unresolvedModuleErrors).toEqual([
      'a.go: no required module provides package github.com/tidwall/gjson; to add it:',
      'lib/b.go: cannot find module providing package github.com/gorilla/websocket: module lookup disabled by GOPROXY=off',
      'lib/c.go: missing go.sum entry for module providing package github.com/google/go-containerregistry/pkg/name (imported by example.com/sdk/lib); to add:',
      'lib/d.go: no required module provides package example.com/sdkextra/pkg; to add it:',
    ]);
  });

  it("sets go's missing go.sum entry for a dependency's go.mod apart by the import it stops at, keeping the tree's own (G2)", async () => {
    writeFileSync(join(treeDirectory, 'go.mod'), 'module example.com/sdk\n\ngo 1.22\n');
    mkdirSync(join(treeDirectory, 'lib'), { recursive: true });
    writeFileSync(
      join(treeDirectory, 'lib', 'b.go'),
      'package lib\n\nimport (\n\t"github.com/gorilla/websocket"\n\tv1 "github.com/google/go-containerregistry/pkg/v1"\n\t"example.com/sdk/internal/gone"\n)\n',
    );
    const message =
      'github.com/tidwall/gjson@v1.18.0: missing go.sum entry for go.mod file; to add it:';
    children.ending = {
      exitCode: 1,
      output: [
        `lib/b.go:4:2: ${message}`,
        '\tgo mod download github.com/tidwall/gjson',
        `lib/b.go:5:2: ${message}`,
        `lib/b.go:6:2: ${message}`,
      ].join('\n'),
    };

    const outcome = await createService(toolchainWithout()).check(model, {
      target: 'go',
      treeDirectory,
    });

    expect(outcome.errors).toEqual([`lib/b.go: ${message}`]);
    expect(outcome.unresolvedModuleErrors).toEqual([
      `lib/b.go: ${message}`,
      `lib/b.go: ${message}`,
    ]);
  });

  it('reads a coloured path without its escape codes', async () => {
    const escape = String.fromCharCode(27);
    children.ending = {
      exitCode: 1,
      output: `${escape}[96msrc/acme/client.py${escape}[0m:${escape}[93m4${escape}[0m:1 - error\n`,
    };

    const outcome = await createService(toolchainWithout()).check(model, {
      target: 'python',
      treeDirectory,
    });

    expect(outcome.flaggedPaths).toEqual(['src/acme/client.py']);
  });

  it('flags a file named only in the middle of a long output, which the excerpt cuts', async () => {
    const filler = (word: string): string => `${word} note: nothing to see here\n`.repeat(200);
    const output = `${filler('head')}src/acme/middle.py:3: error: renamed\n${filler('tail')}`;
    children.ending = { exitCode: 1, output, outputChars: output.length };

    const outcome = await createService(toolchainWithout()).check(model, {
      target: 'python',
      treeDirectory,
    });

    expect(outcome.flaggedPaths).toEqual(['src/acme/middle.py']);
    expect(outcome.outputExcerpt).not.toContain('middle.py');
    expect(outcome.outputExcerpt).toContain('characters of output left out');
    expect(children.requests[0]?.outputLimitChars).toBeGreaterThan(output.length);
  });

  it('reports a failed check with its output, and throws when the check cannot run at all', async () => {
    const service = createService(toolchainWithout());
    children.ending = { exitCode: 1, output: 'vet: ./client.go:3:2: undefined: listAccounts\n' };

    await expect(service.check(model, { target: 'go', treeDirectory })).resolves.toEqual({
      isPassed: false,
      command: 'go vet ./...',
      outputExcerpt: 'vet: ./client.go:3:2: undefined: listAccounts',
      flaggedPaths: ['client.go'],
      errors: ['client.go: undefined: listAccounts'],
      unresolvedModuleErrors: [],
      isUnresolvedImportCascading: false,
      isCheckedAgainstDependency: false,
      treeModuleNames: [],
    });
    children.ending = { exitCode: null, timedOut: true };
    await expect(service.check(model, { target: 'go', treeDirectory })).rejects.toThrow(
      CheckCommandUnavailableException,
    );
    await expect(
      createService(toolchainWithout(ToolchainKind.go)).check(model, {
        target: 'go',
        treeDirectory,
      }),
    ).rejects.toThrow(ToolchainNotFoundException);
    await expect(service.check(model, { target: 'kotlin', treeDirectory })).rejects.toThrow(
      MissingTargetWriterException,
    );
    expect(existsSync(treeDirectory)).toBe(true);
  });
});
