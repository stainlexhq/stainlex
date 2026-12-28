import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { SpecPointerService } from '@stainlex/openapi';
import { pypiRegistry, RegistryAuthMethod } from '@stainlex/sdk-model';
import {
  createWriterKitModule,
  type ISdkTargetWriter,
  TargetReleaseState,
} from '@stainlex/writer-kit';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import { createStubLanguageProfile } from '../../../writer-kit/src/services/language-profile.spec-support.js';
import { createTargetBuildWiring } from '../target-build.wiring.js';
import { buildAcmeTargetInputs } from './acme-model.spec-support.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { TargetCheckService } from './target-check.service.js';

/** A Python and a TypeScript writer that each write one source file: the wiring is keyed by target. */
const stubWriters: readonly ISdkTargetWriter[] = ['typescript', 'python'].map((target) => ({
  target,
  releaseState: TargetReleaseState.shipped,
  reservedTypeNames: [],
  resolveCheckCommands: () => [],
  readmeCheckCommand: null,
  snippetCheckCommand: null,
  buildSnippetCheckFiles: () => [],
  ownedPaths: null,
  isSdkJsonNeeded: () => false,
  languageProfile: createStubLanguageProfile(target),
  inspect: () => ({ shapes: [], warnings: [] }),
  write: () => Promise.resolve([{ path: `client.${target}`, content: 'stub\n' }]),
  buildCheckConfigFiles: () => [],
}));

/**
 * The PyPI publisher through the real target wiring, with stub writers (F39, M6 task 580): the Python output
 * carries `publish-pypi.yml` and `bin/publish-pypi`, and the TypeScript output does not. The checks
 * are faked, so no toolchain runs.
 */
describe('createTargetBuildWiring binds the PyPI publisher to the Python target (task 580)', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-pypi-wiring-'));

  afterAll(() => {
    vi.restoreAllMocks();
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('writes the PyPI files beside the Python SDK only', async () => {
    const writerKitModule = createWriterKitModule(stubWriters, { nextFloat: () => 0.5 });
    const { targetBuildService } = createTargetBuildWiring(
      stubWriters,
      writerKitModule,
      {
        generatorVersion: '0.0.0-test',
        specPointerService: new SpecPointerService(),
        checkEnvironmentListener: silentCheckEnvironmentListener,
        clock: { now: () => new Date(0) },
        snippetSources: [],
      },
      new ChildProcessService(new EnvService(), 1_000),
    );
    vi.spyOn(TargetCheckService.prototype, 'check').mockResolvedValue({
      outcome: TargetCheckOutcome.passed,
      uncheckedReason: null,
    });
    const acmeInputs = await buildAcmeTargetInputs();
    const inputs: ITargetBuildInputs = {
      ...acmeInputs,
      model: {
        ...acmeInputs.model,
        targetPackages: [
          {
            target: 'typescript',
            packageName: 'acme',
            directory: '.',
            releaseAssetPattern: null,
            registries: [],
          },
          {
            target: 'python',
            packageName: 'acme',
            directory: '.',
            releaseAssetPattern: null,
            registries: [
              {
                registry: pypiRegistry,
                authMethod: RegistryAuthMethod.oidc,
                releaseEnvironment: null,
              },
            ],
          },
        ],
      },
      enabledTargets: ['typescript', 'python'],
      configuredTargets: ['typescript', 'python'],
      targetOutputPaths: ['typescript', 'python'].map((target) => ({
        target,
        outputPath: join(temporaryRoot, target),
      })),
    };

    const outcome = await targetBuildService.buildTargets(
      inputs,
      new DiagnosticCollector(diagnosticCatalogue),
    );

    expect(outcome.error).toBeNull();
    expect(readFileSync(join(temporaryRoot, 'python/bin/publish-pypi'), 'utf8')).toContain(
      'uv publish',
    );
    expect(existsSync(join(temporaryRoot, 'python/.github/workflows/publish-pypi.yml'))).toBe(true);
    expect(existsSync(join(temporaryRoot, 'typescript/bin/publish-pypi'))).toBe(false);
    expect(existsSync(join(temporaryRoot, 'typescript/.github/workflows/publish-pypi.yml'))).toBe(
      false,
    );
  });
});
