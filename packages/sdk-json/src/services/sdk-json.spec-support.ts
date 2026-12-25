import { fileURLToPath } from 'node:url';

import { type ISdkModel, ModelNamingService } from '@stainlex/sdk-model';
import { createPythonModule } from '@stainlex/target-python';
import { createTypescriptModule } from '@stainlex/target-typescript';

import { buildFixtureModel } from '../../../writer-kit/test/fixture-model.js';
import type { ISdkJsonSnippetSource } from '../interfaces/i-sdk-json-snippet-source.js';

/** The SDKJSON fixture: `$client`, a sub-resource, `$shared`, `document: false`, snippets and examples. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/sdk-json/', import.meta.url),
);

/**
 * Builds the SDKJSON fixture's model for TypeScript and Python.
 *
 * @returns the SDK model.
 */
export function buildSdkJsonFixtureModel(): Promise<ISdkModel> {
  return buildFixtureModel(fixtureDirectory, ['typescript', 'python']);
}

/**
 * Builds the TypeScript and Python snippet sources, in that order, from the real target modules.
 *
 * @returns the sources.
 */
export function createFixtureSnippetSources(): ISdkJsonSnippetSource[] {
  const modelNamingService = new ModelNamingService();
  const typescriptModule = createTypescriptModule(modelNamingService);
  const pythonModule = createPythonModule(modelNamingService);
  return [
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
}
