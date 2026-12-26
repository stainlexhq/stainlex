import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createArtefactsModule } from '@stainlex/artefacts';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { SpecPointerService } from '@stainlex/openapi';
import { createSdkJsonModule, type ISdkJsonSnippetSource } from '@stainlex/sdk-json';
import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { createPythonModule } from '@stainlex/target-python';
import { createTypescriptModule } from '@stainlex/target-typescript';
import {
  type ISdkJson,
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
import { ShapeMemberService } from './shape-member.service.js';
import { SkippedMemberCascadeService } from './skipped-member-cascade.service.js';
import { SkippedReadmeExampleService } from './skipped-readme-example.service.js';
import { UnsupportedSkipService } from './unsupported-skip.service.js';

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
  new UnsupportedSkipService(
    new ShapeMemberService(),
    new SkippedMemberCascadeService(new ShapeMemberService()),
    new SkippedReadmeExampleService(new ShapeMemberService()),
  ),
);

/** Collects the findings of the build under test. */
let collector = new DiagnosticCollector(diagnosticCatalogue);

/** Builds SDKJSON, with a collector of its own. */
function build(request: ISdkJsonBuildRequest): ISdkJson | null {
  collector = new DiagnosticCollector(diagnosticCatalogue);
  return sdkJsonBuildService.buildIfNeeded(request, collector);
}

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

/** An API with one method neither target can write: it takes a cookie parameter. */
const cookieSpecYaml = `
openapi: 3.0.3
info: { title: Cookie API, version: 1.0.0 }
paths:
  /things:
    get:
      responses: { '200': { description: Things., content: { application/json: { schema: { type: array, items: { type: string } } } } } }
  /track:
    get:
      parameters: [{ name: session, in: cookie, required: true, schema: { type: string } }]
      responses: { '204': { description: Seen. } }
`;

const cookieConfigYaml = `
organization: { name: acme }
environments: { production: https://api.acme.example }
resources:
  things: { methods: { list: get /things, track: get /track } }
targets:
  typescript: { package_name: acme }
  python: { package_name: acme }
`;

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

/** Builds this run's request: the selected targets, every configured target, each writing `model`. */
function buildRequest(
  model: ISdkModel,
  selected: readonly IWriterArtefacts[],
  resolvedTargets: string[] = [],
): ISdkJsonBuildRequest {
  return {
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
    expect(build(buildRequest(plainModel, configuredTargets))).toBeNull();
    const sdkJson = build(buildRequest(mcpModel, configuredTargets));
    expect(sdkJson?.docs.languages).toEqual(['typescript', 'python', 'http']);
    expect(Object.keys(sdkJson?.readme ?? {})).toEqual(['typescript', 'python']);
    expect(sdkJson?.readme.typescript).toContain('npm install acme');
  });

  it('builds the same SDKJSON whichever target is selected', () => {
    const [typescriptTarget] = configuredTargets;
    const everyTarget = build(buildRequest(mcpModel, configuredTargets));
    const typescriptOnly = build(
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
    const sdkJson = build(buildRequest(plainModel, [docsTarget], resolvedTargets));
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
    const sdkJson = build(buildRequest(mcpModel, selected));
    expect(sdkJson?.docs.languages).toEqual(['typescript', 'http']);
    expect(Object.keys(sdkJson?.readme ?? {})).toEqual(['typescript']);
    expect(collector.list()).toMatchObject([
      {
        code: 'Unsupported/Skipped',
        severity: 'warning',
        target: 'python',
        message:
          'The docs have no python pages or samples, as the python target cannot write this SDK yet: a shape.',
      },
    ]);
    refuse.mockImplementation(() => {
      throw new TargetConfigurationException('python', 'Go/ModulePathConflict', 'targets', 'no');
    });
    const misconfigured = build(buildRequest(mcpModel, selected));
    expect(misconfigured?.docs.languages).toEqual(['typescript', 'http']);
    refuse.mockRestore();
  });

  it('leaves one method a language cannot write out of that language alone, and says so (R80)', async () => {
    const directory = join(temporaryRoot, 'cookie');
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'openapi.yml'), cookieSpecYaml);
    writeFileSync(join(directory, 'stainless.yml'), cookieConfigYaml);
    const model = await buildFixtureModel(directory, ['typescript', 'python']);
    const docsTarget = { writer: docsWriter, artefactsModule: null, registryPublishers: [] };
    const sdkJson = build(buildRequest(model, [docsTarget]));

    expect(sdkJson?.docs.languages).toEqual(['typescript', 'python', 'http']);
    for (const language of ['typescript', 'python']) {
      const paths = Object.keys(sdkJson?.decls[language] ?? {});
      expect(paths).toContain('(resource) things > (method) list');
      expect(paths).not.toContain('(resource) things > (method) track');
    }
    expect(sdkJson?.decls.http).toHaveProperty(['(resource) things > (method) track']);
    const findings = collector.list();
    expect(findings.map(({ code, target }) => [code, target])).toEqual([
      ['Unsupported/Skipped', 'typescript'],
      ['Unsupported/Skipped', 'python'],
    ]);
    for (const { message } of findings) {
      expect(message).toContain('leave out what the target cannot write yet: `things.track` (');
    }
  });

  it('says nothing for a language that writes everything', () => {
    build(buildRequest(mcpModel, configuredTargets));
    expect(collector.list()).toEqual([]);
  });

  it('reads each target’s declarations from the model it writes', () => {
    const [typescriptTarget] = configuredTargets;
    const request = buildRequest(
      mcpModel,
      typescriptTarget === undefined ? [] : [typescriptTarget],
    );
    const sdkJson = build({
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
    const sdkJson = build(buildRequest(mcpModel, configuredTargets));
    const { typeScriptWriter } = typescriptModule;
    expect(sdkJsonBuildService.resolveForWriter(typeScriptWriter, mcpModel, sdkJson)).toBe(sdkJson);
    expect(
      sdkJsonBuildService.resolveForWriter(pythonModule.pythonWriter, mcpModel, sdkJson),
    ).toBeNull();
    expect(sdkJsonBuildService.resolveForWriter(typeScriptWriter, plainModel, sdkJson)).toBeNull();
  });
});
