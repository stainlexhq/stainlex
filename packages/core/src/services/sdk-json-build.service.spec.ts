import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createArtefactsModule } from '@stainlex/artefacts';
import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import { SpecPointerService } from '@stainlex/openapi';
import { createSdkJsonModule, type ISdkJsonSnippetSource } from '@stainlex/sdk-json';
import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { createPythonModule } from '@stainlex/target-python';
import { createTypescriptModule } from '@stainlex/target-typescript';
import {
  type ISdkTargetWriter,
  type ITargetWriter,
  TargetConfigurationException,
  TargetReleaseState,
  UnwritableShapeKind,
} from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { buildFixtureModel } from '../../../writer-kit/test/fixture-model.js';
import type { ISdkJsonBuildRequest } from '../interfaces/i-sdk-json-build-request.js';
import type { IWriterArtefacts } from '../interfaces/i-writer-artefacts.js';
import { SdkJsonBuildService } from './sdk-json-build.service.js';

/** The declaration fixture, which both targets write, as it is (no `mcp_server`) and with it added. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/declarations/', import.meta.url),
);
const temporaryRoot = mkdtempSync(join(tmpdir(), 'stainlex-sdk-json-build-'));
const modelNamingService = new ModelNamingService();
const typescriptModule = createTypescriptModule(modelNamingService);
const pythonModule = createPythonModule(modelNamingService);
const snippetSources: ISdkJsonSnippetSource[] = [
  {
    language: 'typescript',
    codeSnippetService: typescriptModule.codeSnippetService,
    languageProfile: typescriptModule.typeScriptWriter.languageProfile,
  },
  {
    language: 'python',
    codeSnippetService: pythonModule.codeSnippetService,
    languageProfile: pythonModule.pythonWriter.languageProfile,
  },
];
const sdkJsonBuildService = new SdkJsonBuildService(
  createSdkJsonModule().sdkJsonService,
  snippetSources,
);

/** A selected target as the target build gives it: the writer and its own artefacts. */
function selectWriter(writer: ISdkTargetWriter): IWriterArtefacts {
  return {
    writer,
    artefactsModule: createArtefactsModule(writer.languageProfile, new SpecPointerService()),
    registryPublishers: [],
  };
}

const configuredTargets: IWriterArtefacts[] = [
  selectWriter(typescriptModule.typeScriptWriter),
  selectWriter(pythonModule.pythonWriter),
];
let plainModel: ISdkModel;
let mcpModel: ISdkModel;

beforeAll(async () => {
  plainModel = await buildFixtureModel(fixtureDirectory, ['typescript', 'python']);
  const mcpDirectory = join(temporaryRoot, 'mcp');
  copyFixture(mcpDirectory);
  mcpModel = await buildFixtureModel(mcpDirectory, ['typescript', 'python']);
});

afterAll(() => {
  rmSync(temporaryRoot, { recursive: true, force: true });
});

/** Copies the fixture with `mcp_server` set on the TypeScript target. */
function copyFixture(directory: string): void {
  mkdirSync(directory, { recursive: true });
  copyFileSync(join(fixtureDirectory, 'openapi.yml'), join(directory, 'openapi.yml'));
  const config = readFileSync(join(fixtureDirectory, 'stainless.yml'), 'utf8').replace(
    'typescript: { package_name: acme }',
    'typescript: { package_name: acme, options: { mcp_server: { package_name: acme-mcp } } }',
  );
  writeFileSync(join(directory, 'stainless.yml'), config);
}

/** M20's docs target as core sees it: no language profile, and it reads SDKJSON. */
const docsWriter: ITargetWriter = {
  target: 'docs',
  releaseState: TargetReleaseState.preview,
  checkCommands: [],
  ownedPaths: null,
  isSdkJsonNeeded: () => true,
  inspect: () => ({ shapes: [], warnings: [] }),
  write: () => Promise.resolve([]),
};

/** The docs target, selected alone. */
const docsTargets: IWriterArtefacts[] = [
  { writer: docsWriter, artefactsModule: null, registryPublishers: [] },
];

/** Builds this run's request: the selected targets, every configured target, each writing `model`. */
function buildRequest(
  model: ISdkModel,
  selected: readonly IWriterArtefacts[],
  resolvedTargets: string[] = [],
  collector = new DiagnosticCollector(diagnosticCatalogue),
): ISdkJsonBuildRequest {
  return {
    collector,
    model,
    selectedTargets: selected,
    configuredTargets,
    resolveTargetModel: (target): ISdkModel => {
      resolvedTargets.push(target);
      return model;
    },
  };
}

describe('SdkJsonBuildService (M8 task 720)', () => {
  it('builds SDKJSON only when a selected writer needs it', () => {
    expect(mcpModel.typescriptTarget?.mcpServer).not.toBeNull();
    expect(
      sdkJsonBuildService.buildIfNeeded(buildRequest(plainModel, configuredTargets)),
    ).toBeNull();
    const sdkJson = sdkJsonBuildService.buildIfNeeded(buildRequest(mcpModel, configuredTargets));
    expect(sdkJson?.docs.languages).toEqual(['typescript', 'python', 'http']);
    expect(Object.keys(sdkJson?.readme ?? {})).toEqual(['typescript', 'python']);
    expect(sdkJson?.readme.typescript).toContain('npm install acme');
  });

  it('reports the samples a language has none of, once per cause, and none in a build with no samples (R-N)', () => {
    const refused = {
      code: 'Test/ValueOmitted',
      specPointer: null,
      description: 'method pets.create: the snippet is not written, because tag is a union',
      cause: 'a required value is a union',
    };
    const render = vi
      .spyOn(pythonModule.codeSnippetService, 'renderMethodSnippets')
      .mockReturnValue({
        language: 'python',
        defaultSnippet: null,
        customSnippets: [],
        warnings: [refused, { ...refused, description: 'the same, for another field' }],
      });
    const collector = new DiagnosticCollector(diagnosticCatalogue);

    sdkJsonBuildService.buildIfNeeded(buildRequest(plainModel, configuredTargets, [], collector));
    expect(collector.list()).toEqual([]);

    // The MCP server's docs index shows no reader a missing sample, so it alone reports none.
    sdkJsonBuildService.buildIfNeeded(buildRequest(mcpModel, configuredTargets, [], collector));
    expect(collector.list()).toEqual([]);

    render.mockClear();
    sdkJsonBuildService.buildIfNeeded(buildRequest(mcpModel, docsTargets, [], collector));
    const { length: methodCount } = render.mock.calls;
    render.mockRestore();
    expect(collector.list()).toEqual([
      expect.objectContaining({
        code: 'Docs/CodeSamplesNotWritten',
        severity: DiagnosticSeverity.note,
        target: 'python',
        message: `${String(methodCount)} of ${String(methodCount)} methods have no python code sample, because a required value is a union.`,
        detail: expect.stringContaining('accounts.retrieve, ') as string,
      }),
    ]);
  });

  it('reports the curl and PowerShell samples left out too, with the same code (R-N)', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const model = { ...mcpModel, client: { ...mcpModel.client, environments: [] } };

    const sdkJson = sdkJsonBuildService.buildIfNeeded(
      buildRequest(model, docsTargets, [], collector),
    );

    expect(sdkJson?.snippets['http.curl']).toEqual({});
    expect(
      collector
        .list()
        .filter(({ target }) => target === null)
        .map(({ code, message }) => `${code}: ${message.replace(/^\d+ of \d+/u, 'N of N')}`),
    ).toEqual(
      ['curl', 'PowerShell'].map(
        (form) =>
          `Docs/CodeSamplesNotWritten: N of N methods have no ${form} code sample, because the config names no environment to send it to.`,
      ),
    );
  });

  it('builds the same SDKJSON whichever target is selected', () => {
    const [typescriptTarget] = configuredTargets;
    const everyTarget = sdkJsonBuildService.buildIfNeeded(
      buildRequest(mcpModel, configuredTargets),
    );
    const typescriptOnly = sdkJsonBuildService.buildIfNeeded(
      buildRequest(mcpModel, typescriptTarget === undefined ? [] : [typescriptTarget]),
    );
    expect(typescriptOnly?.docs.languages).toEqual(['typescript', 'python', 'http']);
    expect(Object.keys(typescriptOnly?.readme ?? {})).toEqual(['typescript', 'python']);
    expect(typescriptOnly).toEqual(everyTarget);
  });

  it('gives a docs target every configured SDK language, each README from its own model', () => {
    const resolvedTargets: string[] = [];
    const docsTarget: IWriterArtefacts = {
      writer: docsWriter,
      artefactsModule: null,
      registryPublishers: [],
    };
    const sdkJson = sdkJsonBuildService.buildIfNeeded(
      buildRequest(plainModel, [docsTarget], resolvedTargets),
    );
    expect(sdkJson?.docs.languages).toEqual(['typescript', 'python', 'http']);
    expect(Object.keys(sdkJson?.readme ?? {})).toEqual(['typescript', 'python']);
    expect(new Set(resolvedTargets)).toEqual(new Set(['typescript', 'python']));
  });

  it('leaves out a configured target that cannot write its model', () => {
    const [typescriptTarget] = configuredTargets;
    const selected = typescriptTarget === undefined ? [] : [typescriptTarget];
    const refuse = vi.spyOn(pythonModule.pythonWriter, 'inspect');
    refuse.mockReturnValue({
      shapes: [
        {
          kind: UnwritableShapeKind.httpMethod,
          specPointer: null,
          configKeyPath: null,
          owner: 'F22',
          description: 'a shape',
        },
      ],
      warnings: [],
    });
    const sdkJson = sdkJsonBuildService.buildIfNeeded(buildRequest(mcpModel, selected));
    expect(sdkJson?.docs.languages).toEqual(['typescript', 'http']);
    expect(Object.keys(sdkJson?.readme ?? {})).toEqual(['typescript']);
    refuse.mockImplementation(() => {
      throw new TargetConfigurationException('python', 'Go/ModulePathConflict', 'targets', 'no');
    });
    const misconfigured = sdkJsonBuildService.buildIfNeeded(buildRequest(mcpModel, selected));
    expect(misconfigured?.docs.languages).toEqual(['typescript', 'http']);
    refuse.mockRestore();
  });

  it('reads each target’s declarations from the model it writes', () => {
    const [typescriptTarget] = configuredTargets;
    const request = buildRequest(
      mcpModel,
      typescriptTarget === undefined ? [] : [typescriptTarget],
    );
    const sdkJson = sdkJsonBuildService.buildIfNeeded({
      ...request,
      resolveTargetModel: (target) =>
        target === 'typescript'
          ? { ...mcpModel, resources: mcpModel.resources.filter(({ name }) => name !== 'pets') }
          : mcpModel,
    });
    const paths = Object.keys(sdkJson?.decls.typescript ?? {});
    expect(paths).toContain('(resource) accounts > (method) retrieve');
    expect(paths).not.toContain('(resource) pets > (method) retrieve');
  });

  it('passes null to writers that do not need it', () => {
    const sdkJson = sdkJsonBuildService.buildIfNeeded(buildRequest(mcpModel, configuredTargets));
    const { typeScriptWriter } = typescriptModule;
    expect(sdkJsonBuildService.resolveForWriter(typeScriptWriter, mcpModel, sdkJson)).toBe(sdkJson);
    expect(
      sdkJsonBuildService.resolveForWriter(pythonModule.pythonWriter, mcpModel, sdkJson),
    ).toBeNull();
    expect(sdkJsonBuildService.resolveForWriter(typeScriptWriter, plainModel, sdkJson)).toBeNull();
  });
});
