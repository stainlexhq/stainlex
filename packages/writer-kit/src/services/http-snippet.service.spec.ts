import { fileURLToPath } from 'node:url';

import type { ISdkModel } from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createTestValueModule } from '../test-value.module.js';
import { HttpSnippetService } from './http-snippet.service.js';
import { SnippetValueService } from './snippet-value.service.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/snippets-http/', import.meta.url),
);
const { parts, testValueDeriverService } = createTestValueModule('http');
const httpSnippetService = new HttpSnippetService(
  new SnippetValueService(testValueDeriverService, parts.testValueFindingService),
);
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['typescript']);
});

/** Writes a top-level resource method's curl snippet. */
function renderCurl(resourceName: string, methodName: string): string | null {
  const resource = model.resources.find(({ name }) => name === resourceName);
  const method = resource?.methods.find(({ name }) => name === methodName);
  if (method === undefined) {
    throw new Error(`no method ${resourceName}.${methodName}`);
  }
  return httpSnippetService.renderCurl(model, { resourcePath: [resourceName], method });
}

describe('HttpSnippetService (M8 task 716)', () => {
  it('writes a bearer token header and fills the path parameter', () => {
    expect(renderCurl('accounts', 'retrieve')).toBe(
      [
        'curl https://api.acme.example/v1/accounts/account_id \\',
        '    -H "Authorization: Bearer $ACME_BEARER_TOKEN"',
      ].join('\n'),
    );
  });

  it('writes basic credentials as -u and a JSON body as -d', () => {
    expect(renderCurl('accounts', 'create')).toBe(
      [
        'curl https://api.acme.example/v1/accounts \\',
        '    -u "$ACME_USERNAME:$ACME_PASSWORD" \\',
        "    -H 'Content-Type: application/json' \\",
        "    -d '{",
        '          "name": "name"',
        "        }'",
      ].join('\n'),
    );
  });

  it('writes an API-key header, the method and a nested body in field order', () => {
    expect(renderCurl('accounts', 'update')).toBe(
      [
        'curl https://api.acme.example/v1/accounts/account_id \\',
        '    -X PUT \\',
        '    -H "X-Api-Key: $ACME_API_KEY" \\',
        "    -H 'Content-Type: application/json' \\",
        "    -d '{",
        '          "limits": {',
        '            "daily": 0',
        '          },',
        '          "name": "name"',
        "        }'",
      ].join('\n'),
    );
  });

  it('writes an API key read in the query beside the query parameters, quoted so it expands', () => {
    expect(renderCurl('accounts', 'search')).toBe(
      'curl "https://api.acme.example/v1/accounts/search?q=q&api_key=$ACME_QUERY_KEY"',
    );
  });

  it('writes a multipart upload as one -F a part, the file read from disk', () => {
    expect(renderCurl('files', 'upload')).toBe(
      [
        'curl https://api.acme.example/v1/files \\',
        '    -H "Authorization: Bearer $ACME_BEARER_TOKEN" \\',
        "    -F 'file=@/path/to/file' \\",
        "    -F 'purpose=purpose'",
      ].join('\n'),
    );
  });

  it('never writes a literal credential', () => {
    const snippets = model.resources.flatMap((resource) =>
      resource.methods.map((method) =>
        httpSnippetService.renderCurl(model, { resourcePath: [resource.name], method }),
      ),
    );

    for (const snippet of snippets) {
      expect(snippet).not.toBeNull();
      expect(snippet).not.toMatch(/My [A-Z]|Bearer [^$]|-u "[^$]|X-Api-Key: [^$]|api_key=[^$]/u);
    }
  });

  it('writes the same snippets on a second run (P3)', () => {
    expect(renderCurl('accounts', 'update')).toBe(renderCurl('accounts', 'update'));
  });
});
