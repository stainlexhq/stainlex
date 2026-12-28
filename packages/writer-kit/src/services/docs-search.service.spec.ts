import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import type { ISdkJson } from '../interfaces/i-sdk-json.js';
import type { ISdkJsonMethod } from '../interfaces/i-sdk-json-method.js';
import { DocsSearchService } from './docs-search.service.js';

/** The SDKJSON fixture; `accounts.internal` is `document: false`, `accounts.create` is `mcp: false`. */
const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/sdk-json/', import.meta.url),
);
const docsSearchService = new DocsSearchService();
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['typescript', 'python']);
});

/** An SDKJSON method of the fixture, as `SdkJsonService` writes it. */
function toMethod(
  path: string,
  name: string,
  endpoint: string,
  summary: string | null,
): ISdkJsonMethod {
  const [httpMethod = ''] = endpoint.split(' ');
  return {
    kind: 'http_method',
    name,
    title: summary ?? name,
    stainlessPath: `(resource) ${path} > (method) ${name}`,
    configRef: '',
    oasRef: '',
    httpMethod,
    endpoint,
    summary,
    description: null,
    deprecated: false,
    security: [],
    errorResponses: [],
  };
}

/** The fixture's SDKJSON, two languages and http, as task 718 builds it (snippets shortened). */
const sdkJson: ISdkJson = {
  name: 'acme',
  kind: 'spec',
  security_schemes: [],
  resources: {
    $client: {
      kind: 'resource',
      name: '$client',
      title: 'Client',
      stainlessPath: '(resource) $client',
      configRef: 'resources.$client',
      methods: { health: toMethod('$client', 'health', 'get /health', 'Check health') },
      models: {},
      subresources: {},
    },
    accounts: {
      kind: 'resource',
      name: 'accounts',
      title: 'Accounts',
      stainlessPath: '(resource) accounts',
      configRef: 'resources.accounts',
      methods: {
        retrieve: toMethod(
          'accounts',
          'retrieve',
          'get /accounts/{account_id}',
          'Retrieve an account',
        ),
        create: toMethod('accounts', 'create', 'post /accounts', 'Create an account'),
      },
      models: {},
      subresources: {
        cards: {
          kind: 'resource',
          name: 'cards',
          title: 'Cards',
          stainlessPath: '(resource) accounts.cards',
          configRef: 'resources.accounts.subresources.cards',
          methods: {
            list: toMethod('accounts.cards', 'list', 'get /accounts/{account_id}/cards', null),
          },
          models: {},
          subresources: {},
        },
      },
    },
  },
  diagnostics: {},
  metadata: {},
  readme: { typescript: '# Acme TypeScript\n', python: '# Acme Python\n' },
  decls: {
    typescript: {
      '(resource) accounts > (method) retrieve': {
        kind: 'http_method',
        stainlessPath: '(resource) accounts > (method) retrieve',
        qualified: 'client.accounts.retrieve',
      },
    },
    python: {},
  },
  snippets: {
    'typescript.default': {
      '(resource) accounts > (method) retrieve': { default: { content: 'ts retrieve' } },
      '(resource) accounts > (method) create': { default: { content: 'ts create' } },
    },
    'python.default': {
      '(resource) accounts > (method) retrieve': { default: { content: 'py retrieve' } },
    },
    'http.curl': {
      '(resource) accounts > (method) retrieve': { default: { content: 'curl retrieve' } },
    },
  },
  snippetResponses: { http: {} },
  docs: { languages: ['typescript', 'python', 'http'] },
};

describe('DocsSearchService (M8 task 719)', () => {
  it('writes the E-9 record field for field for a two-language SDK', () => {
    const entries = docsSearchService.toMethodEntries(sdkJson, model, 'typescript');
    expect(entries[1]).toStrictEqual({
      name: 'retrieve',
      endpoint: '/accounts/{account_id}',
      httpMethod: 'get',
      summary: 'Retrieve an account',
      description: '',
      stainlessPath: '(resource) accounts > (method) retrieve',
      qualified: 'client.accounts.retrieve',
      perLanguage: {
        typescript: { method: 'client.accounts.retrieve', example: 'ts retrieve' },
        python: { example: 'py retrieve' },
        http: { example: 'curl retrieve' },
      },
    });
    expect(entries.map(({ qualified }) => qualified)).toEqual([
      'client.health',
      'client.accounts.retrieve',
      'client.accounts.cards.list',
    ]);
    expect(entries[2]).not.toHaveProperty('perLanguage');
  });

  it('drops methods with mcp: false', () => {
    const paths = docsSearchService
      .toMethodEntries(sdkJson, model, 'typescript')
      .map(({ stainlessPath }) => stainlessPath);
    expect(paths).not.toContain('(resource) accounts > (method) create');
    expect(Object.keys(sdkJson.resources.accounts?.methods ?? {})).toContain('create');
  });

  it('fills perLanguage from the snippets, http from curl', () => {
    const [, retrieve] = docsSearchService.toMethodEntries(sdkJson, model, 'typescript');
    expect(Object.keys(retrieve?.perLanguage ?? {})).toEqual(['typescript', 'python', 'http']);
    expect(retrieve?.perLanguage?.http).toEqual({ example: 'curl retrieve' });
  });

  it('keeps each named example of a language beside its default one', () => {
    const path = '(resource) accounts > (method) retrieve';
    const snippets = {
      ...sdkJson.snippets,
      'python.default': {
        [path]: {
          default: { content: 'py retrieve' },
          'custom:By name': { content: 'py by name' },
          'custom:Example 2': { content: 'py two' },
        },
      },
    };
    const [, retrieve] = docsSearchService.toMethodEntries(
      { ...sdkJson, snippets },
      model,
      'typescript',
    );
    expect(retrieve?.perLanguage?.python).toEqual({
      example: 'py retrieve',
      examples: [
        { name: 'By name', content: 'py by name' },
        { name: 'Example 2', content: 'py two' },
      ],
    });
    expect(retrieve?.perLanguage?.typescript).not.toHaveProperty('examples');
  });

  it('lists one readme entry per language', () => {
    expect(docsSearchService.toReadmeEntries(sdkJson, model)).toEqual([
      { language: 'typescript', content: '# Acme TypeScript\n' },
      { language: 'python', content: '# Acme Python\n' },
    ]);
  });

  /** Projects one README, with `accounts.create` hidden by `mcp: false`. */
  function toReadme(language: string, content: string, snippet = ''): string | undefined {
    const snippets = {
      [`${language}.default`]: {
        '(resource) accounts > (method) create': { default: { content: snippet } },
      },
    };
    const [entry] = docsSearchService.toReadmeEntries(
      { ...sdkJson, readme: { [language]: content }, snippets },
      model,
    );
    return entry?.content;
  }

  it('leaves out a README section whose example calls a method with mcp: false', () => {
    const intro = '# Acme\n\nThe intro.\n\n';
    const create =
      '## Create\n\n```ts\n# not a heading\nawait client.accounts.create({});\n```\n\n';
    const retrieve = '## Retrieve\n\n```ts\nawait client.accounts.retrieve(id);\n```\n';
    expect(toReadme('typescript', `${intro}${create}${retrieve}`)).toBe(`${intro}${retrieve}`);
  });

  it('keeps a section that names a longer call, or is prose about creating accounts', () => {
    const readme = '# Acme\n\n`client.accounts.createMany()` helps to create accounts.\n';
    expect(toReadme('typescript', readme)).toBe(readme);
  });

  it.each([
    ['go', 'account, err := client.Accounts.New(ctx, acme.AccountNewParams{})', undefined],
    ['java', 'Account account = client.accounts().create(params);', undefined],
    ['php', '$account = $client->accounts->create(name: "x");', undefined],
    ['python', 'client.accounts.with_raw_response.create(name="x")', 'client.accounts.create()'],
    ['typescript', 'await client.accounts.create().withResponse();', ''],
    ['typescript', 'await client\n  .accounts\n  .create({});', ''],
  ])('knows a hidden call as %s writes it: %s', (language, call, snippet = call) => {
    expect(toReadme(language, `# Acme\n\n## Use\n\n${call}\n`, snippet)).toBe('# Acme\n\n');
  });

  it('leaves a README with no hidden call byte for byte as it is', () => {
    const readme = '# Acme\r\n\r\nText\r\n## \r\n~~~\n# x\n~~~';
    expect(toReadme('typescript', readme)).toBe(readme);
  });

  it('serializes the entries as a JSON array with a trailing LF, the same on two runs', () => {
    const first = docsSearchService.serializeEntries(
      docsSearchService.toMethodEntries(sdkJson, model, 'typescript'),
    );
    expect(first.startsWith('[\n  {\n    "name": "health",')).toBe(true);
    expect(first.endsWith(']\n')).toBe(true);
    expect(
      docsSearchService.serializeEntries(
        docsSearchService.toMethodEntries(sdkJson, model, 'typescript'),
      ),
    ).toBe(first);
  });
});
