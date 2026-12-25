import { type ISdkModel } from '@stainlex/sdk-model';
import { ReadmeSectionKind } from '@stainlex/writer-kit';
import { describe, expect, it } from 'vitest';

import {
  buildAcmeFixtureModel,
  typeScriptWriter,
} from '../test-support/sdk-pipeline.spec-support.js';

const { languageProfile } = typeScriptWriter;
const acmeModel: ISdkModel = await buildAcmeFixtureModel();
const accounts = acmeModel.resources.find(({ name }) => name === 'accounts');
const retrieve = accounts?.methods.find(({ name }) => name === 'retrieve');
const create = accounts?.methods.find(({ name }) => name === 'create');
if (accounts === undefined || retrieve === undefined || create === undefined) {
  throw new Error('the acme fixture lost its accounts resource');
}
const owner = { clientPath: 'client.accounts', filePath: 'src/resources/accounts.ts' };

/**
 * The rendering members of the TypeScript profile (ON-7, M5a task 423): each returns what the README
 * and `api.md` services wrote before the profile owned it, so the TypeScript files stay byte for byte
 * the same. The expected text is the text those files hold today.
 */
describe('TypeScriptLanguageProfile rendering members', () => {
  it('fences its README code as ts', () => {
    expect(languageProfile.codeFenceLanguage).toBe('ts');
  });

  it('plans the README sections in the order the README has them today', () => {
    expect(languageProfile.readmeSectionPlan).toEqual([
      ReadmeSectionKind.introduction,
      ReadmeSectionKind.mcpServer,
      ReadmeSectionKind.installation,
      ReadmeSectionKind.usage,
      ReadmeSectionKind.streaming,
      ReadmeSectionKind.nestedParams,
      ReadmeSectionKind.fileUploads,
      ReadmeSectionKind.errors,
      ReadmeSectionKind.retries,
      ReadmeSectionKind.timeouts,
      ReadmeSectionKind.pagination,
      ReadmeSectionKind.advancedUsage,
      ReadmeSectionKind.treeShaking,
      ReadmeSectionKind.rawResponses,
      ReadmeSectionKind.logging,
      ReadmeSectionKind.undocumentedRequests,
      ReadmeSectionKind.httpAgent,
      ReadmeSectionKind.defaultHeaders,
      ReadmeSectionKind.browserSupport,
      ReadmeSectionKind.versioning,
      ReadmeSectionKind.requirements,
      ReadmeSectionKind.attribution,
    ]);
  });

  it('renders the client construction with its options, and a comment beside one', () => {
    expect(languageProfile.renderClientConstruction('client', 'Acme', [])).toBe(
      'const client = new Acme();',
    );
    expect(
      languageProfile.renderClientConstruction('client', 'Acme', [
        {
          name: 'apiKey',
          valueSource: languageProfile.renderEnvironmentRead('ACME_API_KEY'),
          comment: 'This is the default and can be omitted',
        },
        { name: 'maxRetries', valueSource: '0', comment: null },
      ]),
    ).toBe(
      [
        'const client = new Acme({',
        "  apiKey: process.env['ACME_API_KEY'], // This is the default and can be omitted",
        '  maxRetries: 0,',
        '});',
      ].join('\n'),
    );
  });

  it('renders the params as an object literal, quoting a key that is not an identifier', () => {
    expect(languageProfile.renderParamsObject([])).toBe('{}');
    expect(
      languageProfile.renderParamsObject([
        { name: 'name', valueSource: "'Jane'", comment: null },
        { name: 'x-trace', valueSource: '2', comment: null },
      ]),
    ).toBe("{ name: 'Jane', 'x-trace': 2 }");
  });

  it('renders the heads of its loops', () => {
    expect(languageProfile.renderIteration('card', 'page.getPaginatedItems()')).toBe(
      'for (const card of page.getPaginatedItems()) {',
    );
    expect(languageProfile.renderAsyncIteration('event', 'stream')).toBe(
      'for await (const event of stream) {',
    );
  });

  it('renders the Types entries of api.md, and none for no type', () => {
    expect(
      languageProfile.renderApiMdTypes('src/resources/accounts.ts', ['Account', 'Page'], acmeModel),
    ).toEqual([
      '- <code><a href="./src/resources/accounts.ts">Account</a></code>',
      '- <code><a href="./src/resources/accounts.ts">Page</a></code>',
    ]);
    expect(languageProfile.renderApiMdTypes('src/resources/accounts.ts', [], acmeModel)).toEqual(
      [],
    );
  });

  it('renders the method entries of api.md as they are written today', () => {
    expect(languageProfile.renderApiMdMethodLine(retrieve, owner, acmeModel)).toBe(
      '- <code title="get /accounts/{account_id}">client.accounts.<a href="./src/resources/accounts.ts">retrieve</a>(accountID) -> Account</code>',
    );
    expect(languageProfile.renderApiMdMethodLine(create, owner, acmeModel)).toBe(
      '- <code title="post /accounts">client.accounts.<a href="./src/resources/accounts.ts">create</a>({ ...params }) -> Account</code>',
    );
  });
});
