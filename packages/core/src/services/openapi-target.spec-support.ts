import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { DiagnosticCollector } from '@stainlex/diagnostics';
import { SpecPointerService } from '@stainlex/openapi';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createWriterKitModule } from '@stainlex/writer-kit';

import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import type { ITargetsOutcome } from '../interfaces/i-targets-outcome.js';
import { createTargetBuildWiring, createTargetModules } from '../target-build.wiring.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';

/** The acme M0 fixture: a workspace, a config and a spec that build. */
const acmeDirectory = fileURLToPath(new URL('../../../../test/fixtures/acme/m0/', import.meta.url));

/**
 * Copies the acme M0 fixture and adds to its config, whose last section is `targets`.
 *
 * @param directory - the copy's directory.
 * @param configLines - the lines added: first any more targets, then any top-level section.
 */
export function copyAcmeWorkspace(directory: string, configLines: readonly string[]): void {
  cpSync(acmeDirectory, directory, { recursive: true });
  const configPath = join(directory, 'stainlex.yml');
  const configText = readFileSync(configPath, 'utf8').trimEnd();
  writeFileSync(configPath, `${[configText, ...configLines].join('\n')}\n`);
}

/**
 * Builds the OpenAPI target through the real target wiring, every SDK target's snippets included.
 * The writer is a preview until task 1568, so `build` does not run it yet.
 *
 * @param inputs - a build's inputs, whose targets are replaced by the OpenAPI target.
 * @param outputPath - where the spec files go.
 * @param collector - receives the findings.
 * @returns how the build ended.
 */
export async function buildOpenApiTarget(
  inputs: ITargetBuildInputs,
  outputPath: string,
  collector: DiagnosticCollector,
): Promise<ITargetsOutcome> {
  const { writers, snippetSources } = createTargetModules(new ModelNamingService());
  const { targetBuildService } = createTargetBuildWiring(
    writers,
    createWriterKitModule(writers, { nextFloat: () => 0.5 }),
    {
      clock: { now: () => new Date(0) },
      generatorVersion: '0.0.0-test',
      specPointerService: new SpecPointerService(),
      checkEnvironmentListener: silentCheckEnvironmentListener,
      snippetSources,
    },
    new ChildProcessService(new EnvService(), 1_000),
  );
  return targetBuildService.buildTargets(
    {
      ...inputs,
      enabledTargets: ['openapi'],
      blockedTargets: [],
      targetModels: [],
      targetOutputPaths: [{ target: 'openapi', outputPath }],
      isTestStepSkipped: false,
    },
    collector,
  );
}
