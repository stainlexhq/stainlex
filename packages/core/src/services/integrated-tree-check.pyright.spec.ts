import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import {
  isSdkTargetWriter,
  type IToolchain,
  TargetWriterRegistryService,
  ToolchainKind,
} from '@stainlex/writer-kit';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { resolvePyrightEntry } from '../../../../tools/seed-pyright.mjs';
import { requirePythonWheelhouse } from '../../../../tools/seed-python-wheelhouse.mjs';
import { createTargetModules } from '../target-build.wiring.js';
import { buildAcmeSdkModel } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { IntegratedTreeCheckService } from './integrated-tree-check.service.js';

/** The repository root, where the seeds are. */
const repositoryRoot = resolve(import.meta.dirname, '../../../..');

/** pyright reads a strict config and the SDK's tests: well within a minute. */
const checkTimeoutMs = 120_000;

/**
 * Finds the seeded CPython 3.14 interpreter: a Python with no third-party package, so pytest never
 * resolves, whatever the machine has installed.
 *
 * @returns its executable.
 * @throws an error naming the seed command when the interpreter or pyright is not seeded.
 */
function requireSeededPython(): string {
  requirePythonWheelhouse(repositoryRoot);
  if (!existsSync(resolvePyrightEntry(repositoryRoot))) {
    throw new Error('pyright is not seeded: run `pnpm seed:pyright`.');
  }
  const cache = join(repositoryRoot, '.cache', 'uv-python');
  const directory = readdirSync(cache).find((name) => /^cpython-3\.14\.\d+-/u.test(name)) ?? '';
  return process.platform === 'win32'
    ? join(cache, directory, 'python.exe')
    : join(cache, directory, 'bin', 'python3');
}

let model: ISdkModel;
let treeDirectory: string;

describe('IntegratedTreeCheckService on the seeded pyright (G2 round 2, fix round 1)', () => {
  beforeAll(async () => {
    model = await buildAcmeSdkModel();
  });

  beforeEach(() => {
    treeDirectory = mkdtempSync(join(tmpdir(), 'stainlex-vet-pyright-spec-'));
    vi.stubEnv('PYTHONNOUSERSITE', '1');
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(treeDirectory, { recursive: true, force: true });
  });

  it('reads a missing pytest as an unresolved third-party import with cascading follow-ons', async () => {
    const python = requireSeededPython();
    const toolchain: IToolchain = {
      resolve: (kind) => (kind === ToolchainKind.python ? python : process.execPath),
    };
    const { writers } = createTargetModules(new ModelNamingService());
    const runner = new CheckCommandRunnerService(
      new TargetWriterRegistryService(writers),
      new ChildProcessService(new EnvService(), checkTimeoutMs),
      toolchain,
      checkTimeoutMs,
    );
    mkdirSync(join(treeDirectory, 'tests'));
    writeFileSync(
      join(treeDirectory, 'pyproject.toml'),
      '[tool.pyright]\ntypeCheckingMode = "strict"\n',
    );
    writeFileSync(
      join(treeDirectory, 'tests', 'test_a.py'),
      'import pytest\n\n\n@pytest.mark.parametrize("x", [1])\ndef test_x(x: int) -> None:\n    assert x\n',
    );

    const outcome = await new IntegratedTreeCheckService(
      writers.filter(isSdkTargetWriter),
      runner,
      toolchain,
      {
        ensurePyright: (): Promise<string> => Promise.resolve(resolvePyrightEntry(repositoryRoot)),
      },
    ).check(model, {
      target: 'python',
      treeDirectory,
    });

    expect(outcome.isPassed).toBe(false);
    expect(outcome.isUnresolvedImportCascading).toBe(true);
    expect(outcome.treeModuleNames).toEqual(['tests']);
    expect(outcome.unresolvedModuleErrors).toEqual([
      'tests/test_a.py: error: Import "pytest" could not be resolved (reportMissingImports)',
    ]);
    expect(outcome.errors).toEqual([
      'tests/test_a.py: error: Type of "mark" is unknown (reportUnknownMemberType)',
      'tests/test_a.py: error: Type of "parametrize" is unknown (reportUnknownMemberType)',
      'tests/test_a.py: error: Untyped function decorator obscures type of function; ignoring decorator (reportUntypedFunctionDecorator)',
    ]);
  }, 180_000);
});
