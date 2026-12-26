import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parse } from 'yaml';

import { DiagnosticSeverity } from '../../packages/diagnostics/src/index.js';
import type {
  IDocsMethod,
  IDocsResource,
  IDocsSdkJson,
} from '../../packages/targets/docs/runtime/interfaces/i-docs-sdk-json.ts';
import {
  docsFixtureNames,
  type IDocsCliRun,
  type IDocsProject,
  readSdkJson,
  readSpecText,
  removeDocsProject,
  resolveSpecFileName,
  runDocsCli,
  stageDocsProject,
} from './m20-docs-proof-support.ts';

/**
 * M20 task 1567 (F32 acceptance 1, F36 acceptance 1): the published specs of the docs fixtures, written by the real
 * `stainlex build` together with the docs site. F36 acceptance 5, that every sample compiles, is
 * `m20-snippets-compile`'s: the samples here are the very ones it compiles.
 */

/** Two targets that install and compile nothing. */
const buildTimeoutMs = 300_000;

/** The `lang` of each `sdk.json` snippet key, as Mintlify's `x-codeSamples` names it. */
const sampleLanguages: Readonly<Record<string, string>> = {
  'typescript.default': 'JavaScript',
  'python.default': 'Python',
  'go.default': 'Go',
  'http.curl': 'Shell',
  'http.powershell': 'PowerShell',
};

/** One entry of `x-codeSamples`. */
interface ICodeSampleEntry {
  readonly lang: string;
  readonly source: string;
}

/** The part of an operation this spec reads. */
interface IOperation {
  readonly 'x-codeSamples'?: readonly ICodeSampleEntry[];
}

/** The part of a spec this spec reads. */
interface ISpec {
  readonly paths: Readonly<Record<string, Readonly<Record<string, IOperation>>>>;
}

/** The names of a path item that hold an operation. */
const httpMethods = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];

/** Reads a spec's operations by `<method> <path>`, the `endpoint` of `sdk.json`. */
function readOperations(text: string): Map<string, IOperation> {
  const { paths } = parse(text, { maxAliasCount: -1 }) as ISpec;
  return new Map(
    Object.entries(paths).flatMap(([path, item]) =>
      Object.entries(item)
        .filter(([method]) => httpMethods.includes(method))
        .map(([method, operation]) => [`${method} ${path}`, operation] as const),
    ),
  );
}

/** Lists the documented methods of `sdk.json`: the endpoint and the path its snippets are under. */
function listMethods(sdk: IDocsSdkJson): IDocsMethod[] {
  const visit = (resource: IDocsResource): IDocsMethod[] => [
    ...Object.values(resource.methods),
    ...Object.values(resource.subresources).flatMap(visit),
  ];
  return Object.values(sdk.resources).flatMap(visit);
}

/** The samples an operation must have: the default snippet of its method in every language that has one. */
function listExpectedSamples(sdk: IDocsSdkJson, stainlessPath: string): ICodeSampleEntry[] {
  return Object.entries(sampleLanguages).flatMap(([key, lang]) => {
    const sample = sdk.snippets[key]?.[stainlessPath]?.default;
    return sample === undefined ? [] : [{ lang, source: sample.content }];
  });
}

describe.each(docsFixtureNames)('the published specs of %s', (name) => {
  // F32 names the file with the transforms only for a config that has some.
  const hasTransforms = name === 'petstore-v3';
  let project: IDocsProject;
  let run: IDocsCliRun;
  let sdk: IDocsSdkJson;
  let decorated: Map<string, IOperation>;
  let source: Map<string, IOperation>;
  let inputText = '';
  let inputName = '';

  /** Reads one published file. */
  const readPublished = (file: string): string =>
    readFileSync(join(project.directory, 'out/openapi', file), 'utf8');

  beforeAll(async () => {
    project = stageDocsProject(name);
    run = await runDocsCli(project, [
      'build',
      '--skip-tests',
      '--target',
      'docs',
      '--target',
      'openapi',
    ]);
    sdk = readSdkJson(project);
    inputName = resolveSpecFileName(name);
    inputText = readSpecText(name);
    source = readOperations(inputText);
    decorated = readOperations(readPublished('openapi.with-code-samples.yml'));
  }, buildTimeoutMs);

  afterAll(() => {
    removeDocsProject(project);
  });

  it('are the input as it is, with the transforms, and with the samples', () => {
    expect(
      run.report.diagnostics
        .filter(({ severity }) => severity === DiagnosticSeverity.error)
        .map(({ code, message }) => `${code}: ${message}`),
    ).toEqual([]);
    expect(run.exitCode).toBe(0);
    expect(
      readdirSync(join(project.directory, 'out/openapi')).filter((file) =>
        file.startsWith('openapi.'),
      ),
    ).toEqual(
      [
        inputName,
        'openapi.with-code-samples.yml',
        ...(hasTransforms ? ['openapi.with-transforms.yml'] : []),
      ].sort(),
    );
    expect(readPublished(inputName)).toBe(inputText);
  });

  it('writes identical samples to the site and the decorated spec', () => {
    const methods = listMethods(sdk);
    expect(methods.length).toBeGreaterThan(10);
    for (const { endpoint, stainlessPath } of methods) {
      const expected = listExpectedSamples(sdk, stainlessPath);
      const actual = decorated.get(endpoint)?.['x-codeSamples'] ?? [];
      expect(new Map(actual.map(({ lang, source: code }) => [lang, code])), endpoint).toEqual(
        new Map(expected.map(({ lang, source: code }) => [lang, code])),
      );
      expect(actual, endpoint).toHaveLength(expected.length);
      // HTTP can call every method, whatever an SDK writer cannot show yet.
      expect(actual.map(({ lang }) => lang)).toEqual(
        expect.arrayContaining(['Shell', 'PowerShell']),
      );
    }
  });

  it('adds nothing but the samples, and none to an operation without a method', () => {
    const configured = new Set(listMethods(sdk).map(({ endpoint }) => endpoint));
    expect([...decorated.keys()]).toEqual([...source.keys()]);
    for (const [endpoint, operation] of decorated) {
      const { 'x-codeSamples': samples, ...rest } = operation;
      expect(samples !== undefined, endpoint).toBe(configured.has(endpoint));
      expect(rest, endpoint).toEqual(source.get(endpoint));
    }
  });

  it.runIf(hasTransforms)('applies the transforms in the file that is named for them', () => {
    const transformed = readOperations(readPublished('openapi.with-transforms.yml'));
    const changed = [...transformed]
      .filter(([, operation]) => 'x-stainless-examples' in operation)
      .map(([endpoint]) => endpoint);

    expect(changed).toEqual(['get /pet/{petId}']);
    expect([...transformed.keys()]).toEqual([...source.keys()]);
  });
});
