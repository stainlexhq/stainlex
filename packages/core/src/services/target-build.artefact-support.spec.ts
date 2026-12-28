import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createArtefactsModule, ReadmeBlockUnitService } from '@stainlex/artefacts';
import { targetDependencies } from '@stainlex/config';
import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
} from '@stainlex/diagnostics';
import { createMockServerModule } from '@stainlex/mock-server';
import { SpecPointerService } from '@stainlex/openapi';
import { ReleaseDoctorService } from '@stainlex/release';
import {
  ArtefactKind,
  createWriterKitModule,
  type ISdkTargetWriter,
  TargetReleaseState,
} from '@stainlex/writer-kit';
import { createSdkJsonModule } from '@stainlex/sdk-json';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { createStubLanguageProfile } from '../../../writer-kit/src/services/language-profile.spec-support.js';
import type { ITargetsOutcome } from '../interfaces/i-targets-outcome.js';
import { buildAcmeTargetInputs } from './acme-model.spec-support.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { SnippetCheckService } from './snippet-check.service.js';
import { DependencyTargetService } from './dependency-target.service.js';
import { ShapeMemberService } from './shape-member.service.js';
import { SkippedMemberCascadeService } from './skipped-member-cascade.service.js';
import { SkippedReadmeExampleService } from './skipped-readme-example.service.js';
import { SdkJsonBuildService } from './sdk-json-build.service.js';
import { TargetBuildService } from './target-build.service.js';
import { TargetCheckService } from './target-check.service.js';
import { TargetFindingMapperService } from './target-finding-mapper.service.js';
import { ToolchainService } from './toolchain.service.js';
import { UnsupportedSkipService } from './unsupported-skip.service.js';
import { createUnusedCheckWorkspaceService } from './check-workspace.spec-support.js';
import { createUnusedProjectCheckService } from './project-check.spec-support.js';

/**
 * A writer whose language profile provides only the language-neutral artefacts, as the Python
 * skeleton's does (ruling ON-25): one source file, no checks.
 */
const neutralWriter: ISdkTargetWriter = {
  target: 'neutral',
  releaseState: TargetReleaseState.preview,
  reservedTypeNames: [],
  resolveCheckCommands: () => [],
  readmeCheckCommand: null,
  snippetCheckCommand: null,
  buildSnippetCheckFiles: () => [],
  ownedPaths: null,
  isSdkJsonNeeded: () => false,
  languageProfile: {
    ...createStubLanguageProfile('neutral'),
    artefactSupport: {
      writtenArtefacts: [ArtefactKind.license, ArtefactKind.stats],
      owner: 'F99 (M9)',
    },
  },
  inspect: () => ({ shapes: [], warnings: [] }),
  write: () => Promise.resolve([{ path: 'client.neutral', content: 'neutral\n' }]),
  buildCheckConfigFiles: () => [],
};

/**
 * An artefact is written for a target only when its language profile provides it, and each one
 * skipped is a Warning, never silent (ruling ON-25, M4 task 325 fix round 3).
 */
describe('TargetBuildService writes only the artefacts a profile provides', () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-artefact-support-'));
  const childProcessService = new ChildProcessService(new EnvService(), 1_000);
  const writerKitModule = createWriterKitModule([neutralWriter], { nextFloat: () => 0.5 });
  const checkCommandRunnerService = new CheckCommandRunnerService(
    writerKitModule.targetWriterRegistryService,
    childProcessService,
    new ToolchainService(new EnvService()),
    1_000,
  );
  const targetBuildService = new TargetBuildService({
    writerArtefacts: [
      {
        writer: neutralWriter,
        artefactsModule: createArtefactsModule(
          neutralWriter.languageProfile,
          new SpecPointerService(),
        ),
        registryPublishers: [],
      },
    ],
    outputFileWriterService: writerKitModule.outputFileWriterService,
    targetCheckService: new TargetCheckService({
      checkWorkspaceService: createUnusedCheckWorkspaceService(),
      projectCheckService: createUnusedProjectCheckService(),
      checkCommandRunnerService,
      readmeBlockCheckService: new ReadmeBlockCheckService(
        new ReadmeBlockUnitService(),
        childProcessService,
        checkCommandRunnerService,
        1_000,
      ),
      snippetCheckService: new SnippetCheckService(checkCommandRunnerService),
      mockServer: createMockServerModule(childProcessService).mockServer,
      pythonCheckEnvironmentService: new PythonCheckEnvironmentService({
        processRunner: childProcessService,
        toolchainService: new ToolchainService(new EnvService()),
        cacheDirectory: temporaryRoot,
        timeoutMs: 1_000,
        listener: silentCheckEnvironmentListener,
      }),
    }),
    generatorVersion: '0.0.0-test',
    sdkJsonBuildService: new SdkJsonBuildService(
      createSdkJsonModule().sdkJsonService,
      [],
      new UnsupportedSkipService(
        new ShapeMemberService(),
        new SkippedMemberCascadeService(new ShapeMemberService()),
        new SkippedReadmeExampleService(new ShapeMemberService()),
      ),
    ),
    targetFindingMapperService: new TargetFindingMapperService(new SpecPointerService()),
    releaseDoctorService: new ReleaseDoctorService(),
    dependencyTargetService: new DependencyTargetService(targetDependencies),
    shapeMemberService: new ShapeMemberService(),
    unsupportedSkipService: new UnsupportedSkipService(
      new ShapeMemberService(),
      new SkippedMemberCascadeService(new ShapeMemberService()),
      new SkippedReadmeExampleService(new ShapeMemberService()),
    ),
  });
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  let outcome: ITargetsOutcome;

  beforeAll(async () => {
    const acmeInputs = await buildAcmeTargetInputs();
    outcome = await targetBuildService.buildTargets(
      {
        ...acmeInputs,
        model: {
          ...acmeInputs.model,
          targetPackages: [
            {
              target: 'neutral',
              packageName: 'acme-neutral',
              directory: '.',
              releaseAssetPattern: null,
              registries: [],
            },
          ],
        },
        enabledTargets: ['neutral'],
        configuredTargets: ['neutral'],
        blockedTargets: [],
        targetModels: [],
        targetOutputPaths: [{ target: 'neutral', outputPath: join(temporaryRoot, 'neutral') }],
        isTestStepSkipped: false,
      },
      collector,
    );
  });

  afterAll(() => {
    rmSync(temporaryRoot, { recursive: true, force: true });
  });

  it('writes the source, LICENSE and .stats.yml, and none of the other artefacts', () => {
    expect(outcome.error).toBeNull();
    expect(outcome.writtenTargets.map(({ target }) => target)).toEqual(['neutral']);
    const present = (path: string): boolean => existsSync(join(temporaryRoot, 'neutral', path));
    expect(['client.neutral', 'LICENSE', '.stats.yml'].filter(present)).toEqual([
      'client.neutral',
      'LICENSE',
      '.stats.yml',
    ]);
    expect(
      ['README.md', 'api.md', 'CONTRIBUTING.md', 'SECURITY.md', 'scripts/mock-spec.json'].filter(
        present,
      ),
    ).toEqual([]);
    expect(readFileSync(join(temporaryRoot, 'neutral', 'LICENSE'), 'utf8')).not.toContain(
      'TypeScript',
    );
  });

  it('warns once per artefact skipped, naming it and its owner', () => {
    const warnings = collector
      .list()
      .filter(({ code }) => code === 'Unsupported/BehaviourNotWritten')
      .map(({ severity, target, message }) => ({ severity, target, message }));

    expect(warnings).toEqual(
      [
        'README.md',
        'api.md',
        'CONTRIBUTING.md, SECURITY.md or CODEOWNERS',
        'MIGRATION.md',
        'the detect-breaking-changes workflow and script',
        'scripts/mock-spec.json',
      ].map((name) => ({
        severity: DiagnosticSeverity.warning,
        target: 'neutral',
        message: `The neutral target does not write ${name} yet (F99 (M9)), so its output has none.`,
      })),
    );
  });
});
