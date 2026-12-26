/**
 * Test support of the sdk-json package (not shipped, not under `src/`): the SDKJSON of a fixture with TypeScript,
 * Python and Go, through the real pipeline and the real targets. The docs site specs render it.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ModelNamingService } from '@stainlex/sdk-model';
import { createGoModule } from '@stainlex/target-go';
import { createPythonModule } from '@stainlex/target-python';
import { createTypescriptModule } from '@stainlex/target-typescript';
import type { ISdkJson } from '@stainlex/writer-kit';

import { buildFixtureModel } from '../../targets/python/test/fixture-model.js';
import { createSdkJsonModule } from '../src/sdk-json.module.js';

/** The languages with a declaration writer. */
const allLanguages = ['typescript', 'python', 'go'];

/**
 * Builds a fixture's SDKJSON.
 *
 * @param fixtureName - the folder under `test/fixtures/`, holding `stainless.yml` and the spec.
 * @param languages - the SDK languages, of TypeScript, Python and Go; each needs its target in the config.
 * @returns the document.
 */
export function buildFixtureSdkJson(
  fixtureName: string,
  languages: readonly string[] = allLanguages,
): Promise<ISdkJson> {
  const directory = fileURLToPath(
    new URL(`../../../test/fixtures/${fixtureName}/`, import.meta.url),
  );
  return buildSdkJsonIn(directory, languages);
}

/**
 * Builds the SDKJSON of a spec and a config written inline, for TypeScript.
 *
 * @param specYaml - the whole spec.
 * @param configYaml - the whole config.
 * @returns the document.
 */
export async function buildInlineSdkJson(specYaml: string, configYaml: string): Promise<ISdkJson> {
  const directory = mkdtempSync(join(tmpdir(), 'stainlex-sdk-json-'));
  writeFileSync(join(directory, 'openapi.yml'), specYaml);
  writeFileSync(join(directory, 'stainless.yml'), configYaml);
  try {
    return await buildSdkJsonIn(directory, ['typescript']);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** Builds the SDKJSON of the spec and the config in a folder. */
async function buildSdkJsonIn(directory: string, languages: readonly string[]): Promise<ISdkJson> {
  const modelNamingService = new ModelNamingService();
  const typescript = createTypescriptModule(modelNamingService);
  const python = createPythonModule(modelNamingService);
  const go = createGoModule(modelNamingService);
  const model = await buildFixtureModel(directory, languages);
  return createSdkJsonModule().sdkJsonService.build(
    model,
    [
      { module: typescript, writer: typescript.typeScriptWriter },
      { module: python, writer: python.pythonWriter },
      { module: go, writer: go.goWriter },
    ]
      .filter(({ writer }) => languages.includes(writer.target))
      .map(({ module, writer }) => ({
        language: writer.languageProfile.snippetLanguage ?? writer.target,
        codeSnippetService: module.codeSnippetService,
        languageProfile: writer.languageProfile,
      })),
    {},
  );
}
