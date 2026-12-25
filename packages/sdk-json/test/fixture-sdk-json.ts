/**
 * Test support of the sdk-json package (not shipped, not under `src/`): the SDKJSON of a fixture with TypeScript,
 * Python and Go, through the real pipeline and the real targets. The docs site specs render it.
 */
import { fileURLToPath } from 'node:url';

import { ModelNamingService } from '@stainlex/sdk-model';
import { createGoModule } from '@stainlex/target-go';
import { createPythonModule } from '@stainlex/target-python';
import { createTypescriptModule } from '@stainlex/target-typescript';
import type { ISdkJson } from '@stainlex/writer-kit';

import { buildFixtureModel } from '../../targets/python/test/fixture-model.js';
import { createSdkJsonModule } from '../src/sdk-json.module.js';

/**
 * Builds a fixture's SDKJSON for TypeScript, Python and Go.
 *
 * @param fixtureName - the folder under `test/fixtures/`, holding `stainless.yml` and the spec.
 * @param specFileName - the spec's file name.
 * @returns the document.
 */
export async function buildFixtureSdkJson(
  fixtureName: string,
  specFileName = 'openapi.yml',
): Promise<ISdkJson> {
  const modelNamingService = new ModelNamingService();
  const typescript = createTypescriptModule(modelNamingService);
  const python = createPythonModule(modelNamingService);
  const go = createGoModule(modelNamingService);
  const directory = fileURLToPath(
    new URL(`../../../test/fixtures/${fixtureName}/`, import.meta.url),
  );
  const model = await buildFixtureModel(directory, ['typescript', 'python', 'go'], specFileName);
  return createSdkJsonModule().sdkJsonService.build(
    model,
    [
      { module: typescript, writer: typescript.typeScriptWriter },
      { module: python, writer: python.pythonWriter },
      { module: go, writer: go.goWriter },
    ].map(({ module, writer }) => ({
      language: writer.languageProfile.snippetLanguage ?? writer.target,
      codeSnippetService: module.codeSnippetService,
      languageProfile: writer.languageProfile,
    })),
    {},
  );
}
