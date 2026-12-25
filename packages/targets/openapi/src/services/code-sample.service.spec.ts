import type { ISdkJson, ISdkJsonMethod } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';
import { type Document, parse, parseDocument } from 'yaml';

import { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';
import type { ICodeSampleSettings } from '../interfaces/i-code-sample-settings.js';
import { CodeSampleService } from './code-sample.service.js';
import { CodeSampleFieldService } from './code-sample-field.service.js';
import { CodeSampleSettingsService } from './code-sample-settings.service.js';

/** Builds SDKJSON with one method per endpoint and one snippet per key, `<key> <endpoint>`. */
function buildSdkJson(endpoints: readonly string[], snippetKeys: readonly string[]): ISdkJson {
  const methods = endpoints.map((endpoint, index): ISdkJsonMethod => ({
    kind: 'http_method',
    name: `m${String(index)}`,
    title: '',
    stainlessPath: `(resource) pets > (method) m${String(index)}`,
    configRef: '',
    oasRef: '',
    httpMethod: endpoint.split(' ')[0] ?? '',
    endpoint,
    summary: null,
    description: null,
    deprecated: false,
    security: [],
  }));
  return {
    name: 'acme',
    kind: 'spec',
    security_schemes: [],
    resources: {
      pets: {
        kind: 'resource',
        name: 'pets',
        title: 'Pets',
        stainlessPath: '(resource) pets',
        configRef: '',
        methods: Object.fromEntries(methods.map((method) => [method.name, method])),
        models: {},
        subresources: {},
      },
    },
    diagnostics: {},
    metadata: {},
    readme: {},
    decls: {},
    snippets: Object.fromEntries(
      snippetKeys.map((key) => [
        key,
        Object.fromEntries(
          methods.map(({ stainlessPath, endpoint }) => [
            stainlessPath,
            { default: { content: `${key}\n${endpoint}` } },
          ]),
        ),
      ]),
    ),
    snippetResponses: {},
    docs: { languages: ['typescript', 'python', 'http'] },
  };
}

const allKeys = ['typescript.default', 'python.default', 'http.curl', 'http.powershell'];
const settingsService = new CodeSampleSettingsService();
const service = new CodeSampleService(settingsService, new CodeSampleFieldService());

/** Decorates a spec whose configured endpoint is `get /pets`. */
function decorate(text: string, overrides: Partial<ICodeSampleSettings> = {}): Document {
  const document = parseDocument(text);
  service.decorate(document, {
    sdkJson: buildSdkJson(['get /pets'], allKeys),
    settings: {
      providers: [CodeSampleProvider.xCodeSamples],
      languages: ['typescript', 'python'],
      endpointsWithoutHttp: new Set(),
      ...overrides,
    },
  });
  return document;
}

/** Decorates `get /pets` holding the given fields, and gives the operation back as data. */
function decorateOperation(fields: string, overrides: Partial<ICodeSampleSettings> = {}): unknown {
  return decorate(`paths:\n  /pets:\n    get: ${fields}\n`, overrides).toJS() as unknown;
}

/** What `decorateOperation` gives for an operation with these fields. */
function operationWith(fields: object): object {
  return { paths: { '/pets': { get: fields } } };
}

describe('CodeSampleService (F36, M20 task 1557)', () => {
  const typescriptSample = { lang: 'JavaScript', source: 'typescript.default\nget /pets' };
  const pythonSample = { lang: 'Python', source: 'python.default\nget /pets' };

  it('writes one x-codeSamples entry per language on every configured operation', () => {
    const spec =
      'paths: {/pets: {get: {summary: List}, post: {}, parameters: []}, /cats: {get: {}}}';

    expect(decorate(spec).toJS()).toEqual({
      paths: {
        '/pets': {
          get: { summary: 'List', 'x-codeSamples': [typescriptSample, pythonSample] },
          post: {},
          parameters: [],
        },
        '/cats': { get: {} },
      },
    });
  });

  it('writes x-readme.samples-languages for readme', () => {
    expect(decorateOperation('{}', { providers: [CodeSampleProvider.readme] })).toEqual(
      operationWith({
        'x-readme': {
          'samples-languages': ['node', 'python'],
          'code-samples': [
            { language: 'node', code: typescriptSample.source },
            { language: 'python', code: pythonSample.source },
          ],
        },
      }),
    );
  });

  it('keeps what x-readme already says', () => {
    const written =
      '{x-readme: {explorer-enabled: false, samples-languages: [shell, python], code-samples: [{language: python, code: mine, name: Mine}]}}';

    expect(decorateOperation(written, { providers: [CodeSampleProvider.readme] })).toEqual(
      operationWith({
        'x-readme': {
          'explorer-enabled': false,
          'samples-languages': ['shell', 'python', 'node'],
          'code-samples': [
            { language: 'python', code: 'mine', name: 'Mine' },
            { language: 'node', code: typescriptSample.source },
          ],
        },
      }),
    );
  });

  it('keeps a hand-written python snippet verbatim', () => {
    const written = '{x-stainless-snippets: {python: "client.pets  # mine\\n"}}';

    expect(decorateOperation(written, { providers: [CodeSampleProvider.stainless] })).toEqual(
      operationWith({
        'x-stainless-snippets': {
          python: 'client.pets  # mine\n',
          typescript: typescriptSample.source,
        },
      }),
    );
  });

  it('counts a hand-written node snippet as the TypeScript one', () => {
    expect(
      decorateOperation('{x-stainless-snippets: {node: mine}}', {
        providers: [CodeSampleProvider.stainless],
      }),
    ).toEqual(
      operationWith({ 'x-stainless-snippets': { node: 'mine', python: pythonSample.source } }),
    );
  });

  it('keeps hand-written x-codeSamples first and never lists a language twice', () => {
    const mine = { lang: 'python', label: 'My sample', source: 'mine' };

    expect(
      decorateOperation(
        `{x-codeSamples: ${JSON.stringify([mine, { lang: 'Ruby', source: 'r' }])}}`,
      ),
    ).toEqual(
      operationWith({ 'x-codeSamples': [mine, { lang: 'Ruby', source: 'r' }, typescriptSample] }),
    );
  });

  it('reads x-code-samples as x-codeSamples, listing a sample in both once', () => {
    const mine = { lang: 'Node.js', source: 'mine' };
    const other = { lang: 'Python', source: 'other' };

    expect(decorateOperation(`{x-code-samples: ${JSON.stringify([mine])}}`)).toEqual(
      operationWith({ 'x-codeSamples': [mine, pythonSample] }),
    );
    expect(
      decorateOperation(
        `{x-codeSamples: ${JSON.stringify([mine])}, x-code-samples: ${JSON.stringify([mine, other])}}`,
      ),
    ).toEqual(operationWith({ 'x-codeSamples': [mine, other] }));
  });

  it("leaves x-code-samples in ReadMe's own shape alone", () => {
    const written = [{ language: 'python', code: 'mine' }];

    expect(decorateOperation(`{x-code-samples: ${JSON.stringify(written)}}`)).toEqual(
      operationWith({
        'x-code-samples': written,
        'x-codeSamples': [typescriptSample, pythonSample],
      }),
    );
  });

  it('leaves out raw HTTP samples where every method skips http', () => {
    expect(
      decorateOperation('{}', {
        languages: ['python', 'curl', 'powershell'],
        endpointsWithoutHttp: new Set(['get /pets']),
      }),
    ).toEqual(operationWith({ 'x-codeSamples': [pythonSample] }));
  });

  it('decorates the operation a path item reference reaches', () => {
    const document = decorate(
      "paths: {/pets: {$ref: '#/components/pathItems/Pets'}}\ncomponents: {pathItems: {Pets: {get: {}}}}\n",
    );

    expect(document.toJS()).toEqual({
      paths: { '/pets': { $ref: '#/components/pathItems/Pets' } },
      components: {
        pathItems: { Pets: { get: { 'x-codeSamples': [typescriptSample, pythonSample] } } },
      },
    });
  });

  it('writes the samples as readable blocks and changes no other line', () => {
    const spec = `# Pets\npaths:\n  /pets:\n    get:\n      summary: List # all\n      responses: {}\n`;

    expect(decorate(spec, { languages: ['python'] }).toString()).toBe(
      `${spec}      x-codeSamples:\n        - lang: Python\n          source: |-\n            python.default\n            get /pets\n`,
    );
  });

  it('takes time in proportion to the number of operations', () => {
    const measure = (count: number): number => {
      const endpoints = Array.from({ length: count }, (_, index) => `get /pets/${String(index)}`);
      const paths = endpoints.map((endpoint): [string, object] => [
        endpoint.slice(4),
        { get: { summary: 'x' } },
      ]);
      const document = parseDocument(JSON.stringify({ paths: Object.fromEntries(paths) }));
      const source = {
        sdkJson: buildSdkJson(endpoints, allKeys),
        settings: {
          providers: [CodeSampleProvider.xCodeSamples],
          languages: ['typescript', 'python'],
          endpointsWithoutHttp: new Set<string>(),
        },
      };
      const startedAt = performance.now();
      service.decorate(document, source);
      const elapsedMs = performance.now() - startedAt;
      expect(parse(document.toString()) as object).toHaveProperty(
        ['paths', '/pets/7', 'get', 'x-codeSamples', 'length'],
        2,
      );
      return elapsedMs;
    };
    measure(500);
    const smallMs = measure(500);

    // Four times the operations: 16 times the time would be a loop within a loop.
    expect(measure(2_000)).toBeLessThan(Math.max(smallMs, 20) * 10);
  });
});
