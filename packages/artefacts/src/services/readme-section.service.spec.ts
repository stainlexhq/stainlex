import type { IJsonObject } from '@stainlex/config';
import { SpecPointerService } from '@stainlex/openapi';
import {
  BrowserState,
  type IMethodModel,
  type IReadmeExampleModel,
  type IReadmeModel,
  type ISdkModel,
  ModelNamingService,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import { createTypeScriptWriter } from '../../../targets/typescript/src/test-support/sdk-pipeline.spec-support.js';
import { createArtefactsModule } from '../artefacts.module.js';
import { loadAcmeFixture } from './acme-fixture.spec-support.js';

const { model } = await loadAcmeFixture();

const typeScriptWriter = createTypeScriptWriter(new ModelNamingService());
const { readmeFileService } = createArtefactsModule(
  typeScriptWriter.languageProfile,
  new SpecPointerService(),
);

/** Builds one README example calling `accounts.<methodName>`, with the slot's own keys over the defaults. */
function example(
  name: string,
  methodName: string,
  params: IJsonObject,
  keys: Partial<IReadmeExampleModel> = {},
): IReadmeExampleModel {
  return {
    name,
    resourcePath: ['accounts'],
    methodName,
    params,
    responseProperty: null,
    assignTo: null,
    fileParam: null,
    filePath: null,
    exampleProperties: null,
    ...keys,
  };
}

/** The acme model with the given README examples and README settings laid over it. */
function withReadme(
  readmeExamples: readonly IReadmeExampleModel[],
  readme: Partial<IReadmeModel> = {},
): ISdkModel {
  return { ...model, readmeExamples, readme: { ...model.readme, ...readme } };
}

/** Builds the README of a model and returns its text. */
function render(sdkModel: ISdkModel): string {
  return readmeFileService.build(sdkModel).content;
}

/** The text of one `##` or `###` section, from its heading to the next heading. */
function sectionOf(content: string, heading: string): string {
  const [, rest = ''] = content.split(`${heading}\n`);
  return rest.split(/\n#{2,3} /)[0] ?? '';
}

const createDefault = example('default', 'create', { name: 'Jane' });

/** An example of the slot that calls `accounts.retrieve('acc_1')`. */
function retrieveAccount(
  name: string,
  keys: Partial<IReadmeExampleModel> = {},
): IReadmeExampleModel {
  return example(name, 'retrieve', { account_id: 'acc_1' }, keys);
}

/** The acme model whose `accounts.retrieve` returns a page. */
function withPaginatedRetrieve(sdkModel: ISdkModel): ISdkModel {
  const retrieve = sdkModel.resources
    .flatMap(({ methods }) => methods)
    .find(({ name }) => name === 'retrieve');
  const itemType = retrieve?.responseType;
  if (retrieve === undefined || itemType === null || itemType === undefined) {
    throw new Error('the acme fixture lost accounts.retrieve');
  }
  const paginated: IMethodModel = {
    ...retrieve,
    pagination: { schemeName: 'cursor', itemType, itemName: null, hasPageAlias: false },
  };
  return {
    ...sdkModel,
    resources: sdkModel.resources.map((resource) => ({
      ...resource,
      methods: resource.methods.map((method) => (method.name === 'retrieve' ? paginated : method)),
    })),
  };
}

describe('ReadmeSectionService', () => {
  it("the retries section calls the retries slot's endpoint", () => {
    const content = render(withReadme([createDefault, retrieveAccount('retries')]));

    expect(sectionOf(content, '### Retries')).toContain(
      "await client.accounts.retrieve('acc_1', { maxRetries: 5 });",
    );
    expect(sectionOf(content, '### Timeouts')).toContain(
      "await client.accounts.create({ name: 'Jane' }, { timeout: 5 * 1000 });",
    );
  });

  it('picks the usage example by the slot name default, not by position', () => {
    const content = render(withReadme([retrieveAccount('errors'), createDefault]));

    expect(sectionOf(content, '## Usage')).toContain("client.accounts.create({ name: 'Jane' })");
  });

  it('the headline slot is the usage example, with assign_to and response_property', () => {
    const headline = retrieveAccount('headline', { assignTo: 'account', responseProperty: 'id' });
    const usage = sectionOf(render(withReadme([createDefault, headline])), '## Usage');

    expect(usage).toContain("const account = await client.accounts.retrieve('acc_1');");
    expect(usage).toContain('console.log(account.id);');
  });

  it("default_client_example_name names the client in every snippet, the call's callee included", () => {
    const content = render(withReadme([createDefault], { clientVariableName: 'acme' }));

    expect(content).toContain('const acme = new Acme({');
    expect(content).toContain("await acme.accounts.create({ name: 'Jane' })");
    expect(content).not.toContain('client.accounts');
  });

  it('an unpaginated SDK has no pagination section', () => {
    const content = render(withReadme([createDefault, retrieveAccount('pagination')]));

    expect(content).not.toContain('Pagination');
    expect(content).not.toContain('for await');
  });

  it('a paginated SDK iterates the pagination slot with for await and pages by hand', () => {
    const content = render(
      withPaginatedRetrieve(withReadme([createDefault, retrieveAccount('pagination')])),
    );
    const section = sectionOf(content, '## Pagination');

    expect(section).toContain("for await (const item of client.accounts.retrieve('acc_1')) {");
    expect(section).toContain('page.hasNextPage()');
  });

  it('a paginated SDK without a pagination slot gets prose and no call', () => {
    const section = sectionOf(
      render(withPaginatedRetrieve(withReadme([createDefault]))),
      '## Pagination',
    );

    expect(section).toContain('paginated');
    expect(section).not.toContain('```');
  });

  it('include_stainless_attribution false writes no attribution', () => {
    expect(render(withReadme([createDefault], { includeAttribution: false }))).not.toContain(
      'stainlex',
    );
  });

  it('include_stainless_attribution true links stainlex and calls it the open-source Stainless alternative', () => {
    const content = render(withReadme([createDefault], { includeAttribution: true }));

    expect(content).toContain(
      'This SDK was generated with [stainlex](https://stainlex.dev), the open-source Stainless alternative.',
    );
  });

  it('readme_title and the screencast head the README', () => {
    const content = render(
      withReadme([createDefault], {
        title: 'Acme',
        screencastUrl: 'https://cdn.acme.example/demo.mp4',
      }),
    );

    expect(content.startsWith('# Acme API Library\n')).toBe(true);
    expect(content).toContain('<video src="https://cdn.acme.example/demo.mp4" controls></video>');
  });

  it('a readme_title that already ends in API Library is not suffixed twice', () => {
    expect(
      render(withReadme([createDefault], { title: 'Acme API Library' })).startsWith(
        '# Acme API Library\n',
      ),
    ).toBe(true);
  });

  it('shows the error response properties of errors.example_properties', () => {
    const errors = example(
      'errors',
      'create',
      { name: 'Jane' },
      { exampleProperties: { code: 'name_taken' } },
    );
    const section = sectionOf(render(withReadme([createDefault, errors])), '## Handling errors');

    expect(section).toContain("console.log(err.error); // { code: 'name_taken' }");
  });

  it('raw responses, default headers, nested params and fetchOptions show their slot examples', () => {
    const content = render(
      withReadme([
        createDefault,
        retrieveAccount('raw_response'),
        retrieveAccount('default_headers'),
        retrieveAccount('nested_params'),
        retrieveAccount('http_agent'),
      ]),
    );
    const rawResponse = sectionOf(content, '### Raw responses');

    expect(rawResponse).toContain("client.accounts.retrieve('acc_1').asResponse()");
    expect(rawResponse).toContain('.withResponse()');
    expect(sectionOf(content, '### Default headers')).toContain("client.accounts.retrieve('acc_1'");
    expect(sectionOf(content, '### Nested params')).toContain("client.accounts.retrieve('acc_1')");
    expect(sectionOf(content, '### Configuring the HTTP client')).toContain(
      "client.accounts.retrieve('acc_1', { fetchOptions:",
    );
  });

  it.each([
    [{ responseProperty: 'id' }, 'const response = await', 'console.log(response.id);'],
    [
      { responseProperty: 'owner-id', assignTo: 'account' },
      'const account = await',
      "console.log(account['owner-id']);",
    ],
  ])(
    'logs the response_property of the nested_params example %j, and nothing without one (F46, T4)',
    (keys, assigned, logged) => {
      const nested = sectionOf(
        render(withReadme([createDefault, retrieveAccount('nested_params', keys)])),
        '### Nested params',
      );
      const plain = sectionOf(
        render(withReadme([createDefault, retrieveAccount('nested_params')])),
        '### Nested params',
      );

      expect(nested).toContain(`${assigned} client.accounts.retrieve('acc_1');\n${logged}`);
      expect(plain).toContain("\nawait client.accounts.retrieve('acc_1');");
      expect(plain).not.toContain('console.log');
    },
  );

  it('writes the same README bytes with or without a Python raw_streaming_response example', () => {
    const withoutOverride = render(withReadme([createDefault, retrieveAccount('raw_response')]));
    const withOverride = render(
      withReadme([
        createDefault,
        retrieveAccount('raw_response'),
        retrieveAccount('raw_streaming_response'),
      ]),
    );

    expect(withOverride).toBe(withoutOverride);
  });

  it('a slot the config does not set writes no section of its own', () => {
    const content = render(withReadme([createDefault]));

    for (const heading of ['Default headers', 'Nested params', 'Configuring the HTTP client']) {
      expect(content).not.toContain(heading);
    }
  });

  it('documents logging with the SDK-prefixed environment variable, and undocumented requests', () => {
    const content = render(withReadme([createDefault]));

    expect(sectionOf(content, '### Logging')).toContain('ACME_LOG');
    expect(sectionOf(content, '### Logging')).toContain("logLevel: 'debug'");
    expect(sectionOf(content, '### Calling an endpoint that has no method')).toContain(
      "await client.post('/example/path'",
    );
  });

  it("writes browser support from the client's browser state", () => {
    const withBrowser = (state: BrowserState): string =>
      sectionOf(
        render({
          ...withReadme([createDefault]),
          client: { ...model.client, browser: { state, message: null, headers: [] } },
        }),
        '### Browser support',
      );

    expect(withBrowser(BrowserState.dangerousAllow)).toContain('dangerouslyAllowBrowser: true');
    expect(withBrowser(BrowserState.disallow)).toContain('throws');
    expect(withBrowser(BrowserState.disallow)).not.toContain('dangerouslyAllowBrowser');
    expect(withBrowser(BrowserState.allow)).toContain('browser');
  });

  it('writes the versioning section from what the package does, with no release policy', () => {
    const content = render(withReadme([createDefault]));

    expect(sectionOf(content, '## Versioning')).toContain('User-Agent');
    expect(content).not.toMatch(/semver|minor version/i);
  });
});
