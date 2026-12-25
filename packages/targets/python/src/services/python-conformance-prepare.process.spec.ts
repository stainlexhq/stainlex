import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { ModelNamingService } from '@stainlex/sdk-model';
import { ToolchainKind } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { EnvService, ToolchainService } from '../../../../core/src/index.js';
import { requirePythonWheelhouse } from '../../../../../tools/seed-python-wheelhouse.mjs';
import { buildFixtureModel } from '../../test/fixture-model.js';
import {
  execFileText,
  installTimeoutMs,
  repositoryRoot,
  writeFiles,
} from '../../test/python-process.js';
import type { IPythonRuntimeLeg } from '../interfaces/i-python-runtime-leg.js';
import { createPythonModule } from '../python.module.js';
import { createTestPythonModule, skeletonFixtureDirectory } from './python-fixture.spec-support.js';

/** A venv's Python, by platform. */
const venvPython = process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python';

/**
 * M5 task 426, fix round 1: the conformance driver's prepare commands run again in a fixture root
 * that already has a `.venv`, as a second non-isolated `stainlex conformance` run does. uv 0.10.2
 * refuses an existing venv unless told what to do with it, so the venv is created with `--clear`
 * (`uv venv --help`: "Remove any existing files or directories at the target path"). Every run gets a
 * venv on its own leg, and never an SDK installed by an earlier run.
 */
describe('the Python conformance driver prepares a fixture root that already has a venv (M5 task 426)', () => {
  const uv = new ToolchainService(new EnvService()).resolve(ToolchainKind.uv);
  let root: string;

  beforeAll(async () => {
    requirePythonWheelhouse(repositoryRoot);
    root = mkdtempSync(join(tmpdir(), 'stainlex-python-prepare-'));
    const model = await buildFixtureModel(skeletonFixtureDirectory, ['python']);
    writeFiles(
      join(root, 'sdk'),
      await createTestPythonModule().pythonWriter.write(model, {
        generatorVersion: '0.0.0-spec',
        sdkJson: null,
        dependencyReleases: new Map(),
      }),
    );
  });

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
  });

  /**
   * Runs one leg's prepare commands in the fixture root, then asks the venv for its Python and Pydantic.
   *
   * @param leg - the runtime leg.
   * @returns `<python version> <pydantic version>`.
   */
  async function prepareOn(leg: IPythonRuntimeLeg): Promise<string> {
    const driver = createPythonModule(new ModelNamingService(), leg).pythonConformanceDriver;
    for (const { args, env } of driver.prepareCommands()) {
      const variables = Object.fromEntries((env ?? []).map(({ name, value }) => [name, value]));
      await execFileText(uv, args, {
        cwd: root,
        env: new EnvService().resolveChildEnvironment(variables),
      });
    }
    const { stdout } = await execFileText(join(root, '.venv', venvPython), [
      '-I',
      '-c',
      'import platform, pydantic; print(platform.python_version(), pydantic.VERSION)',
    ]);
    return stdout.trim();
  }

  it(
    'prepares twice on one leg, then once on another, each time on the leg it names',
    async () => {
      expect(await prepareOn({ pythonVersion: '3.14', pydanticMajor: 2 })).toMatch(
        /^3\.14\.\d+ 2\./u,
      );
      expect(await prepareOn({ pythonVersion: '3.14', pydanticMajor: 2 })).toMatch(
        /^3\.14\.\d+ 2\./u,
      );
      expect(await prepareOn({ pythonVersion: '3.9', pydanticMajor: 1 })).toMatch(
        /^3\.9\.\d+ 1\./u,
      );
    },
    installTimeoutMs,
  );
});
