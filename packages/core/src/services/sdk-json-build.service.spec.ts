import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createArtefactsModule } from '@stainlex/artefacts';
import { SpecPointerService } from '@stainlex/openapi';
import { createSdkJsonModule, type ISdkJsonSnippetSource } from '@stainlex/sdk-json';
import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { createPythonModule } from '@stainlex/target-python';
import { createTypescriptModule } from '@stainlex/target-typescript';
import type { ISdkTargetWriter } from '@stainlex/writer-kit';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../../writer-kit/test/fixture-model.js';
import type { IWriterArtefacts } from '../interfaces/i-writer-artefacts.js';
import { SdkJsonBuildService } from './sdk-json-build.service.js';

/** The SDKJSON fixture, built as it is (no `mcp_server`) and with `mcp_server` added. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/sdk-json/', import.meta.url),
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

const selectedTargets = [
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

describe('SdkJsonBuildService (M8 task 720)', () => {
  it('builds SDKJSON only when a selected writer needs it', () => {
    expect(mcpModel.typescriptTarget?.mcpServer).not.toBeNull();
    expect(
      sdkJsonBuildService.buildIfNeeded(plainModel, selectedTargets, ['typescript', 'python']),
    ).toBeNull();
    const sdkJson = sdkJsonBuildService.buildIfNeeded(mcpModel, selectedTargets, [
      'typescript',
      'python',
    ]);
    expect(sdkJson?.docs.languages).toEqual(['typescript', 'python', 'http']);
    expect(Object.keys(sdkJson?.readme ?? {})).toEqual(['typescript', 'python']);
    expect(sdkJson?.readme.typescript).toContain('npm install acme');
  });

  it('carries the snippets of the enabled targets only', () => {
    const sdkJson = sdkJsonBuildService.buildIfNeeded(mcpModel, selectedTargets, ['typescript']);
    expect(sdkJson?.docs.languages).toEqual(['typescript', 'http']);
  });

  it('passes null to writers that do not need it', () => {
    const sdkJson = sdkJsonBuildService.buildIfNeeded(mcpModel, selectedTargets, ['typescript']);
    const { typeScriptWriter } = typescriptModule;
    expect(sdkJsonBuildService.resolveForWriter(typeScriptWriter, mcpModel, sdkJson)).toBe(sdkJson);
    expect(
      sdkJsonBuildService.resolveForWriter(pythonModule.pythonWriter, mcpModel, sdkJson),
    ).toBeNull();
    expect(sdkJsonBuildService.resolveForWriter(typeScriptWriter, plainModel, sdkJson)).toBeNull();
  });
});
