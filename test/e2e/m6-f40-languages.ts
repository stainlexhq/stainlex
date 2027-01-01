import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EnvService, ToolchainService } from '@stainlex/core';
import { ToolchainKind } from '@stainlex/writer-kit';

import { resolveGoEnvironment } from '../../tools/lib/go-environment.mjs';
import {
  PYTHON_VERSION,
  resolvePythonEnvironment,
  resolveWheelhouseDirectory,
} from '../../tools/seed-python-wheelhouse.mjs';
import { cacheEnvironment, repositoryRoot } from './e2e-support.js';
import type { IF40ActionRun } from './interfaces/i-f40-action-run.js';
import type { IF40Language } from './interfaces/i-f40-language.js';
import { installTarball, linkToolchain } from './m6-f40-action-support.js';

const toolchain = new ToolchainService(new EnvService());

/** The Go module the fixture's `production_repo` names. */
const goModulePath = 'github.com/acme/acme-sdk';

/**
 * Runs commands in order in one directory and stops at the first that fails.
 *
 * @param cwd - where they run.
 * @param environment - variables on top of this process's.
 * @param commands - each command and its arguments.
 * @returns how the last one that ran ended.
 */
function runInOrder(
  cwd: string,
  environment: Readonly<Record<string, string>>,
  commands: ReadonlyArray<readonly [command: string, ...args: string[]]>,
): IF40ActionRun {
  let run: IF40ActionRun = { exitCode: null, stdout: '', stderr: 'nothing ran' };
  for (const [command, ...args] of commands) {
    const outcome = spawnSync(command, args, {
      cwd,
      encoding: 'utf8',
      env: new EnvService().resolveChildEnvironment(environment),
    });
    run = { exitCode: outcome.status, stdout: outcome.stdout, stderr: outcome.stderr };
    if (run.exitCode !== 0) {
      return run;
    }
  }
  return run;
}

/** Installs the wheel with pip into a venv of the seeded Python, its dependencies from the wheelhouse. */
function installWheel(root: string, wheel: string): IF40ActionRun {
  const consumer = mkdtempSync(join(root, 'consumer-'));
  const python = join(consumer, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const environment = {
    ...resolvePythonEnvironment(repositoryRoot),
    PIP_NO_INDEX: '1',
    PIP_FIND_LINKS: resolveWheelhouseDirectory(repositoryRoot),
    PIP_DISABLE_PIP_VERSION_CHECK: '1',
  };
  const found = runInOrder(consumer, environment, [
    [toolchain.resolve(ToolchainKind.uv), 'python', 'find', '--offline', PYTHON_VERSION],
  ]);
  return runInOrder(consumer, environment, [
    [found.stdout.trim(), '-m', 'venv', consumer],
    [python, '-m', 'pip', 'install', wheel],
    [python, '-c', 'import acme; assert acme.Acme.cards; print(acme.__name__, end="")'],
  ]);
}

/** Replaces the module by its directory in a new module, gets it, and builds a program that uses it. */
function installGoModule(root: string, directory: string): IF40ActionRun {
  const consumer = mkdtempSync(join(root, 'consumer-'));
  writeFileSync(join(consumer, 'go.mod'), 'module example.invalid/consumer\n\ngo 1.22\n');
  writeFileSync(
    join(consumer, 'main.go'),
    `package main\n\nimport acme "${goModulePath}"\n\nfunc main() {\n\tclient := acme.NewClient()\n\t_ = client.Cards.Delete\n}\n`,
  );
  const go = toolchain.resolve(ToolchainKind.go);
  return runInOrder(consumer, resolveGoEnvironment(repositoryRoot), [
    [go, 'mod', 'edit', '-replace', `${goModulePath}=${directory}`],
    [go, 'get', goModulePath],
    [go, 'build', '-o', 'consumer.exe', '.'],
    [go, 'list', '-m', '-f', 'acme', goModulePath],
  ]);
}

/** Installs the npm tarball and prints the installed package's name. */
function installNpmTarball(root: string, tarball: string): IF40ActionRun {
  const run = installTarball(root, tarball);
  return run.exitCode === 0
    ? { ...run, stdout: (JSON.parse(run.stdout) as { name: string }).name }
    : run;
}

/** TypeScript: its packages come from the action's own toolchain, and pnpm packs from the seeded store. */
export const typescriptF40Language: IF40Language = {
  target: 'typescript',
  options: '    options:\n      package_manager: pnpm\n      browser: { state: dangerous_allow }\n',
  isStreamingAndUploadWritten: true,
  customFile: ['custom.ts', 'export const custom = 1;\n'],
  environment: {},
  setupActions: [],
  artefactLine:
    /`typescript`: `(artefacts\/typescript\/[^`]+\.tgz)`; install with `npm install <file>`/,
  missingTestTool: {
    createVariables: (root) => ({
      STAINLEX_TOOLCHAIN_NODE_MODULES: linkToolchain(
        join(mkdtempSync(join(root, 'toolchain-')), 'node_modules'),
        ['jest'],
      ),
    }),
    message: /jest\/bin\/jest\.js is not installed with stainlex nor in /,
  },
  install: installNpmTarball,
};

/** Python and Go: uv, pyright and Go run offline on the seeded caches, as every e2e build runs them. */
export const pythonAndGoF40Languages: readonly IF40Language[] = [
  {
    target: 'python',
    options: '',
    isStreamingAndUploadWritten: false,
    customFile: ['custom.py', 'custom = 1\n'],
    // The SDK's `.python-version` names a patch release that uv would download: offline, the seeded one builds it.
    environment: { ...cacheEnvironment, UV_PYTHON: PYTHON_VERSION },
    setupActions: ['astral-sh/setup-uv'],
    artefactLine:
      /`python`: `(artefacts\/python\/[^`]+\.whl)`, `artefacts\/python\/[^`]+\.tar\.gz`; install the wheel with `pip install <file>`/,
    missingTestTool: null,
    install: installWheel,
  },
  {
    target: 'go',
    options: '',
    isStreamingAndUploadWritten: false,
    customFile: ['custom.go', 'package acme\n\n// Custom is custom code.\nconst Custom = 1\n'],
    environment: cacheEnvironment,
    setupActions: ['actions/setup-go'],
    artefactLine:
      /`go`: `(artefacts\/go)`; install with `go mod edit -replace <module>=<directory>`, then `go get <module>`/,
    missingTestTool: null,
    install: installGoModule,
  },
];
