import type { DiagnosticCollector } from '@stainlex/diagnostics';
import { SpecPointerService } from '@stainlex/openapi';
import { ModelNamingService } from '@stainlex/sdk-model';
import { createDocsModule } from '@stainlex/target-docs';
import { createWriterKitModule } from '@stainlex/writer-kit';

import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import type { ITargetBuildInputs } from '../interfaces/i-target-build-inputs.js';
import type { ITargetsOutcome } from '../interfaces/i-targets-outcome.js';
import { createTargetBuildWiring, createTargetModules } from '../target-build.wiring.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { SystemClock } from './system.clock.js';

/**
 * Builds a docs site through the real target wiring, with the docs target as the only one enabled, as
 * `targets: { docs: {} }` gives. The writer is a preview until task 1568, so `build` does not run it yet.
 *
 * @param inputs - a build's inputs, whose targets are replaced by the docs target.
 * @param sitePath - the site's root.
 * @param collector - receives the findings.
 * @param check - whether the site is checked, which installs and builds it, and whether that is offline.
 * @returns how the build ended.
 */
export async function buildDocsSite(
  inputs: ITargetBuildInputs,
  sitePath: string,
  collector: DiagnosticCollector,
  check: Pick<ITargetBuildInputs, 'isProjectCheckSkipped' | 'isOffline'> = {
    isProjectCheckSkipped: true,
    isOffline: false,
  },
): Promise<ITargetsOutcome> {
  const writers = [createDocsModule().docsWriter];
  const { targetBuildService } = createTargetBuildWiring(
    writers,
    createWriterKitModule(writers, { nextFloat: () => 0.5 }),
    {
      generatorVersion: '0.0.0-test',
      specPointerService: new SpecPointerService(),
      checkEnvironmentListener: silentCheckEnvironmentListener,
      clock: new SystemClock(),
      snippetSources: [],
    },
    new ChildProcessService(new EnvService(), 1_000),
  );
  return targetBuildService.buildTargets(
    {
      ...inputs,
      enabledTargets: ['docs'],
      configuredTargets: ['docs'],
      blockedTargets: [],
      targetModels: [],
      targetOutputPaths: [{ target: 'docs', outputPath: sitePath }],
      isTestStepSkipped: false,
      ...check,
    },
    collector,
  );
}

/**
 * Writes a docs site through the real target wiring with every target registered, as a project with SDK targets has
 * it: each configured SDK's snippets and declarations are in `sdk.json`. The site is not checked.
 *
 * @param inputs - a build's inputs, whose configured targets are the languages the site documents.
 * @param sitePath - the site's root.
 * @param collector - receives the findings.
 * @returns how the build ended.
 */
export async function buildDocsSiteOfSdks(
  inputs: ITargetBuildInputs,
  sitePath: string,
  collector: DiagnosticCollector,
): Promise<ITargetsOutcome> {
  const { writers, snippetSources } = createTargetModules(new ModelNamingService());
  const { targetBuildService } = createTargetBuildWiring(
    writers,
    createWriterKitModule(writers, { nextFloat: () => 0.5 }),
    {
      generatorVersion: '0.0.0-test',
      specPointerService: new SpecPointerService(),
      checkEnvironmentListener: silentCheckEnvironmentListener,
      clock: { now: () => new Date(0) },
      snippetSources,
    },
    new ChildProcessService(new EnvService(), 1_000),
  );
  return targetBuildService.buildTargets(
    {
      ...inputs,
      enabledTargets: ['docs'],
      targetOutputPaths: [{ target: 'docs', outputPath: sitePath }],
      isProjectCheckSkipped: true,
    },
    collector,
  );
}
