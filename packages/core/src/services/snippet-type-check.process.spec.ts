import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createArtefactsModule, ReadmeBlockUnitService } from '@stainlex/artefacts';
import {
  DiagnosticCollector,
  DiagnosticSeverity,
  diagnosticCatalogue,
  type IDiagnostic,
} from '@stainlex/diagnostics';
import { createMockServerModule } from '@stainlex/mock-server';
import { SpecPointerService } from '@stainlex/openapi';
import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { createGoModule } from '@stainlex/target-go';
import { createPythonModule } from '@stainlex/target-python';
import { createTypescriptModule } from '@stainlex/target-typescript';
import {
  type IOutputFile,
  type ISdkTargetWriter,
  TargetWriterRegistryService,
} from '@stainlex/writer-kit';
import { afterAll, describe, expect, it, vi } from 'vitest';

import { useSeededCheckEnvironment } from '../../../../test/support/seeded-check-environment.mjs';
import { buildFixtureModel as buildGoFixtureModel } from '../../../targets/go/test/fixture-model.js';
import { buildFixtureModel as buildPythonFixtureModel } from '../../../targets/python/test/fixture-model.js';
import { buildFixtureModel as buildTypeScriptFixtureModel } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';
import { silentCheckEnvironmentListener } from '../constants/python-check-environment.constant.js';
import { TargetCheckOutcome } from '../enums/target-check-outcome.enum.js';
import { CheckCommandRunnerService } from './check-command-runner.service.js';
import { ChildProcessService } from './child-process.service.js';
import { EnvService } from './env.service.js';
import { refuseDependencyOutputPath } from './refuse-dependency-output-path.function.js';
import { PythonCheckEnvironmentService } from './python-check-environment.service.js';
import { ReadmeBlockCheckService } from './readme-block-check.service.js';
import { SnippetCheckService } from './snippet-check.service.js';
import { TargetCheckService } from './target-check.service.js';
import { ToolchainService } from './toolchain.service.js';
import { createUnusedCheckWorkspaceService } from './check-workspace.spec-support.js';
import { createUnusedProjectCheckService } from './project-check.spec-support.js';

/** The basic snippet fixture of M8 task 715: accounts and messages, in the three languages. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/snippets/', import.meta.url),
);

/** The method whose hand-written snippet is broken, and its place in a finding. */
const brokenMethodName = 'retrieve';
const brokenMethodPath = 'accounts.retrieve';

/** Compiling every snippet of the fixture, then the SDK's own lint: within ten minutes, offline. */
const checkTimeoutMs = 600_000;

const scratchRoot = mkdtempSync(join(tmpdir(), 'stainlex-snippet-type-check-'));
const processes = new ChildProcessService(new EnvService(), checkTimeoutMs);
const modelNamingService = new ModelNamingService();
const { typeScriptWriter } = createTypescriptModule(modelNamingService);
const { pythonWriter } = createPythonModule(modelNamingService);
const { goWriter } = createGoModule(modelNamingService);
const runner = new CheckCommandRunnerService(
  new TargetWriterRegistryService([typeScriptWriter, pythonWriter, goWriter]),
  processes,
  new ToolchainService(new EnvService()),
  checkTimeoutMs,
);

/**
 * One language's side of the check: its writer, how it builds the fixture's model, and a snippet
 * that cannot compile in it.
 */
interface ILanguageCase {
  writer: ISdkTargetWriter;
  buildModel: (directory: string, enabledTargets: readonly string[]) => Promise<ISdkModel>;
  brokenCode: string;
}

/**
 * Builds the Go fixture model on the v2 surface, the one that writes streaming (the v1 surface
 * refuses it by design), so `messages.create` is checked too.
 *
 * @param directory - the fixture's directory.
 * @param enabledTargets - the targets the extension scan treats as enabled.
 * @returns the SDK model.
 */
async function buildGoV2Model(
  directory: string,
  enabledTargets: readonly string[],
): Promise<ISdkModel> {
  const model = await buildGoFixtureModel(directory, enabledTargets);
  if (model.goTarget === null) {
    throw new Error('the snippets fixture has no Go target');
  }
  return { ...model, goTarget: { ...model.goTarget, enableV2: true } };
}

const languageCases: readonly ILanguageCase[] = [
  {
    writer: typeScriptWriter,
    buildModel: buildTypeScriptFixtureModel,
    brokenCode: "import Acme from 'acme';\nconst missing: string = 1;\nconsole.log(Acme, missing);",
  },
  {
    writer: pythonWriter,
    buildModel: buildPythonFixtureModel,
    brokenCode: 'from acme import Acme\n\nclient = Acme()\nclient.accounts.nope()',
  },
  {
    writer: goWriter,
    buildModel: buildGoV2Model,
    brokenCode: 'package main\n\nfunc main() {\n\tundefinedFunction()\n}',
  },
];

/**
 * Runs the checks of a writer as `build` does, with the test step skipped, on a model's SDK.
 *
 * @param writer - the writer.
 * @param model - the SDK model.
 * @param name - a directory name unique in this file.
 * @returns the checks' outcome and the diagnostics they raised.
 */
async function checkSdk(
  writer: ISdkTargetWriter,
  model: ISdkModel,
  name: string,
): Promise<{ outcome: TargetCheckOutcome; diagnostics: readonly IDiagnostic[] }> {
  const sdkPath = join(scratchRoot, `${name}-sdk`);
  for (const file of await writer.write(model, {
    generatorVersion: '0.0.0-test',
    sdkJson: null,
    dependencyReleases: new Map(),
  })) {
    mkdirSync(dirname(join(sdkPath, file.path)), { recursive: true });
    writeFileSync(join(sdkPath, file.path), file.content);
  }
  const collector = new DiagnosticCollector(diagnosticCatalogue);
  const check = new TargetCheckService({
    checkWorkspaceService: createUnusedCheckWorkspaceService(),
    projectCheckService: createUnusedProjectCheckService(),
    checkCommandRunnerService: runner,
    readmeBlockCheckService: new ReadmeBlockCheckService(
      new ReadmeBlockUnitService(),
      processes,
      runner,
      checkTimeoutMs,
    ),
    snippetCheckService: new SnippetCheckService(runner),
    mockServer: createMockServerModule(processes).mockServer,
    pythonCheckEnvironmentService: new PythonCheckEnvironmentService({
      processRunner: processes,
      toolchainService: new ToolchainService(new EnvService()),
      cacheDirectory: join(scratchRoot, 'cache'),
      timeoutMs: checkTimeoutMs,
      listener: silentCheckEnvironmentListener,
    }),
  });
  const { outcome } = await check.check(
    {
      selectedTarget: {
        writer,
        artefactsModule: createArtefactsModule(writer.languageProfile, new SpecPointerService()),
        registryPublishers: [],
        outputPath: sdkPath,
      },
      model,
      sdkPath,
      mockSpecPath: null,
      readmeContent: null,
      isTestStepSkipped: true,
      isOffline: false,
      resolveDependencyOutputPath: refuseDependencyOutputPath,
    },
    collector,
  );
  return { outcome, diagnostics: collector.list() };
}

/**
 * Replaces one method's hand-written snippets with one in a language, which the renderer writes
 * verbatim in place of the generated default.
 *
 * @param model - the SDK model.
 * @param language - the snippet language.
 * @param code - the snippet.
 * @returns the model with `accounts.retrieve` carrying the snippet.
 */
function withHandWrittenSnippet(model: ISdkModel, language: string, code: string): ISdkModel {
  return {
    ...model,
    resources: model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map((method) =>
        resource.name === 'accounts' && method.name === brokenMethodName
          ? { ...method, snippets: [{ target: language, code }] }
          : method,
      ),
    })),
  };
}

/**
 * Makes every streaming method one that only streams, as `param_discriminator: null` does.
 *
 * @param model - the SDK model.
 * @returns the model.
 */
function withStreamOnlyMessages(model: ISdkModel): ISdkModel {
  return {
    ...model,
    resources: model.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map((method) => ({
        ...method,
        streaming: method.streaming && { ...method.streaming, paramDiscriminator: null },
      })),
    })),
  };
}

/**
 * Type-checks the fixture's snippets with each language's own toolchain, from the seeded offline
 * caches (M8 task 717, M20 S6): `tsc`, pyright and `go vet`.
 */
describe('the snippet type check on a written SDK (M8 task 717)', () => {
  useSeededCheckEnvironment();

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true });
  }, checkTimeoutMs);

  for (const { writer, buildModel, brokenCode } of languageCases) {
    const language = writer.target;

    it(
      `type-checks every ${language} snippet of the fixture`,
      async () => {
        const model = await buildModel(fixtureDirectory, [language]);

        const { outcome, diagnostics } = await checkSdk(writer, model, `${language}-basic`);

        expect(
          diagnostics
            .filter(({ severity }) => severity === DiagnosticSeverity.error)
            .map(({ code, message }) => `${code}: ${message}`),
        ).toEqual([]);
        expect(outcome).toBe(TargetCheckOutcome.passed);
      },
      checkTimeoutMs,
    );

    it(
      `fails a broken generated ${language} snippet with detail naming its method`,
      async () => {
        const model = await buildModel(fixtureDirectory, [language]);
        const buildFiles = writer.buildSnippetCheckFiles.bind(writer);
        vi.spyOn(writer, 'buildSnippetCheckFiles').mockImplementation((...args) =>
          buildFiles(...args).map((file) =>
            file.path.includes(`${brokenMethodPath}.default`)
              ? { ...file, content: brokenCode }
              : file,
          ),
        );

        const { diagnostics } = await checkSdk(writer, model, `${language}-broken`);
        vi.restoreAllMocks();

        const failures = diagnostics.filter(({ code }) => code === 'Snippet/TypeCheckFailed');
        expect(failures).toHaveLength(1);
        expect(failures[0]?.message).toContain(`method ${brokenMethodPath} (default)`);
        expect(failures[0]?.message).toContain('snippets');
      },
      checkTimeoutMs,
    );
  }

  it(
    'type-checks the Go snippet of a method that only streams (R-J)',
    async () => {
      const model = withStreamOnlyMessages(await buildGoV2Model(fixtureDirectory, ['go']));
      const buildFiles = vi.spyOn(goWriter, 'buildSnippetCheckFiles');

      const { outcome, diagnostics } = await checkSdk(goWriter, model, 'go-stream-only');

      const units = buildFiles.mock.results.flatMap(({ value }) => value as readonly IOutputFile[]);
      vi.restoreAllMocks();
      expect(units.map(({ content }) => content).join()).toContain(
        'stream := client.Messages.NewStreaming(',
      );
      expect(
        diagnostics
          .filter(({ severity }) => severity === DiagnosticSeverity.error)
          .map(({ code, message }) => `${code}: ${message}`),
      ).toEqual([]);
      expect(outcome).toBe(TargetCheckOutcome.passed);
    },
    checkTimeoutMs,
  );

  it(
    'leaves a hand-written snippet that does not compile out of the check (R36)',
    async () => {
      const model = withHandWrittenSnippet(
        await buildTypeScriptFixtureModel(fixtureDirectory, ['typescript']),
        'typescript',
        languageCases[0]?.brokenCode ?? '',
      );

      const { outcome, diagnostics } = await checkSdk(typeScriptWriter, model, 'typescript-hand');

      expect(
        diagnostics
          .filter(({ severity }) => severity === DiagnosticSeverity.error)
          .map(({ code, message }) => `${code}: ${message}`),
      ).toEqual([]);
      expect(outcome).toBe(TargetCheckOutcome.passed);
    },
    checkTimeoutMs,
  );
});
