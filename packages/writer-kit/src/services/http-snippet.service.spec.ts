import { fileURLToPath } from 'node:url';

import {
  CredentialRole,
  type ISdkModel,
  ParameterLocation,
  SecuritySchemeKind,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createHttpSnippetService } from '../code-snippet.module.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/snippets-http/', import.meta.url),
);
const snippetsDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/snippets/', import.meta.url),
);
const httpSnippetService = createHttpSnippetService();
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['typescript']);
});

/** Finds a top-level resource method, with its path. */
function locate(resourceName: string, methodName: string): ILocatedResourceMethod {
  const resource = model.resources.find(({ name }) => name === resourceName);
  const method = resource?.methods.find(({ name }) => name === methodName);
  if (method === undefined) {
    throw new Error(`no method ${resourceName}.${methodName}`);
  }
  return { resourcePath: [resourceName], method };
}

/** Writes a top-level resource method's curl snippet. */
function renderCurl(resourceName: string, methodName: string, sdkModel = model): string | null {
  return httpSnippetService.renderCurl(sdkModel, locate(resourceName, methodName));
}

/** Gives the model one option's `read_env` replaced. */
function withReadEnv(optionName: string, environmentVariable: string): ISdkModel {
  const options = model.client.options.map((option) =>
    option.name === optionName ? { ...option, environmentVariable } : option,
  );
  return { ...model, client: { ...model.client, options } };
}

/** Gives the model one security scheme replaced in part. */
function withScheme(schemeName: string, apiKeyName: string, authKeyword: string): ISdkModel {
  const securitySchemes = model.client.securitySchemes.map((scheme) =>
    scheme.name === schemeName ? { ...scheme, apiKeyName, authKeyword } : scheme,
  );
  return { ...model, client: { ...model.client, securitySchemes } };
}

describe('HttpSnippetService (M8 task 716)', () => {
  it('writes a bearer token header, the variable alone in double quotes, and quotes the URL', () => {
    expect(renderCurl('accounts', 'retrieve')).toBe(
      [
        "curl 'https://api.acme.example/v1/accounts/account_id' \\",
        `    -H 'Authorization: Bearer '"$ACME_BEARER_TOKEN"`,
      ].join('\n'),
    );
  });

  it('writes basic credentials as -u and a derived JSON body as -d', () => {
    expect(renderCurl('accounts', 'create')).toBe(
      [
        "curl 'https://api.acme.example/v1/accounts' \\",
        '    -u "$ACME_USERNAME":"$ACME_PASSWORD" \\',
        "    -H 'Content-Type: application/json' \\",
        "    -d '{",
        '          "name": "name"',
        "        }'",
      ].join('\n'),
    );
  });

  it("writes a README example's hostile text literally: a path value with ' and *, a body with quotes, $(), a backtick and ;", () => {
    expect(renderCurl('accounts', 'update')).toBe(
      [
        "curl 'https://api.acme.example/v1/accounts/it'\\''s%20a*' \\",
        '    -X PUT \\',
        `    -H 'X-Api-Key: '"$ACME_API_KEY" \\`,
        "    -H 'Content-Type: application/json' \\",
        "    -d '{",
        '          "limits": {',
        '            "daily": 5',
        '          },',
        '          "name": "Jane \\"$(id)\\" `id`; echo"',
        "        }'",
      ].join('\n'),
    );
  });

  it('writes an example query with a list, then the API key read in the query, which alone expands', () => {
    expect(renderCurl('accounts', 'search')).toBe(
      `curl 'https://api.acme.example/v1/accounts/search?q=a%20b&tags=x&tags=y''&api_key='"$ACME_QUERY_KEY"`,
    );
  });

  it("sends a README example's file_param as the upload file, and a text part starting @ as a string", () => {
    expect(renderCurl('files', 'upload')).toBe(
      [
        "curl 'https://api.acme.example/v1/files' \\",
        `    -H 'Authorization: Bearer '"$ACME_BEARER_TOKEN" \\`,
        "    -F 'file=@/path/to/file' \\",
        "    --form-string 'purpose=@/etc/passwd'",
      ].join('\n'),
    );
  });

  it.each(['ACME"KEY', 'ACME$KEY', 'ACME`id`', 'ACME;id', 'ACME KEY', '1ACME'])(
    'refuses a credential variable %j that is not a shell name, with a Note',
    (variable) => {
      const outcome = httpSnippetService.renderCurlSnippet(
        withReadEnv('api_key', variable),
        locate('accounts', 'update'),
      );

      expect(outcome.snippet).toBeNull();
      expect(outcome.warnings).toEqual([
        expect.objectContaining({
          code: 'Unsupported/ReadmeBlockOmitted',
          configKeyPath: 'client_settings.opts.api_key',
          description: `method accounts.update: the curl and PowerShell snippets are left out, because option api_key reads its credential from ${JSON.stringify(variable)}, which is not a shell variable name`,
        }),
      ]);
    },
  );

  it("single-quotes a spec's API-key name and auth keyword, whatever they hold", () => {
    const hostile = withScheme('HeaderKey', 'X-Key"; $(id) `x`', "Tok'en $(id)");
    const bearer = withScheme('BearerAuth', 'unused', "Tok'en $(id)");

    expect(renderCurl('accounts', 'update', hostile)).toContain(
      `-H 'X-Key"; $(id) \`x\`: '"$ACME_API_KEY"`,
    );
    expect(renderCurl('accounts', 'retrieve', bearer)).toContain(
      `-H 'Authorization: Tok'\\''en $(id) '"$ACME_BEARER_TOKEN"`,
    );
  });

  it('sends an optional array body and a composed body, as the language snippets do', async () => {
    const snippetsModel = await buildFixtureModel(snippetsDirectory, ['typescript']);
    const orders = snippetsModel.resources.find(({ name }) => name === 'orders');
    const importAll = orders?.methods.find(({ name }) => name === 'import_all');
    const amend = orders?.methods.find(({ name }) => name === 'amend');
    if (importAll === undefined || amend === undefined) {
      throw new Error('no method orders.import_all or orders.amend');
    }

    expect(
      httpSnippetService.renderCurl(snippetsModel, {
        resourcePath: ['orders'],
        method: importAll,
      }),
    ).toMatch(/ -d '\[\s+\{\s+"id": "id"\s+\}\s+\]'$/u);
    expect(
      httpSnippetService.renderCurl(snippetsModel, { resourcePath: ['orders'], method: amend }),
    ).toContain('"id": "id"');
  });

  it('warns once for a hostile basic username', () => {
    const outcome = httpSnippetService.renderCurlSnippet(
      withReadEnv('username', 'BAD VAR'),
      locate('accounts', 'create'),
    );

    expect(outcome.snippet).toBeNull();
    expect(outcome.warnings).toHaveLength(1);
  });

  it.each([
    ['its token option', CredentialRole.value, '$ACME_TOKEN'],
    [
      'a variable of the client, for a scheme of client credentials',
      CredentialRole.clientId,
      '$ACME_ACCESS_TOKEN',
    ],
  ])(
    'sends an OAuth2 token from %s, in curl and PowerShell alike (R-O)',
    (_from, credentialRole, variable) => {
      const base = withReadEnv('bearer_token', 'ACME_TOKEN');
      const { client } = base;
      const oauthModel = {
        ...base,
        client: {
          ...client,
          options: client.options.map((option) =>
            option.name === 'bearer_token' ? { ...option, credentialRole } : option,
          ),
          securitySchemes: client.securitySchemes.map((scheme) =>
            scheme.name === 'BearerAuth' ? { ...scheme, kind: SecuritySchemeKind.oauth2 } : scheme,
          ),
        },
      };
      const located = locate('accounts', 'retrieve');

      expect(httpSnippetService.renderCurl(oauthModel, located)).toContain(
        `-H 'Authorization: Bearer '"${variable}"`,
      );
      expect(httpSnippetService.renderPowerShell(oauthModel, located)).toContain(
        variable.replace('$', '$env:'),
      );
    },
  );

  it('shows the first scheme the spec lists, of an operation that accepts several (R-O)', () => {
    const { resourcePath, method } = locate('accounts', 'retrieve');
    const [bearer = []] = method.securityAlternatives;
    const [header = []] = locate('accounts', 'update').method.securityAlternatives;
    const curl = (alternatives: typeof method.securityAlternatives): string | null =>
      httpSnippetService.renderCurl(model, {
        resourcePath,
        method: { ...method, securityAlternatives: alternatives },
      });

    expect(curl([bearer, header])).toBe(curl([bearer]));
    expect(curl([header, bearer])).toBe(curl([header]));
    expect(curl([bearer])).not.toBe(curl([header]));
  });

  it.each([SecuritySchemeKind.digest])(
    'keeps the snippet of a %s scheme, which writes no credential, whatever its variable',
    (kind) => {
      const hostile = withReadEnv('bearer_token', 'BAD VAR');
      const securitySchemes = hostile.client.securitySchemes.map((scheme) =>
        scheme.name === 'BearerAuth' ? { ...scheme, kind } : scheme,
      );
      const outcome = httpSnippetService.renderCurlSnippet(
        { ...hostile, client: { ...hostile.client, securitySchemes } },
        locate('accounts', 'retrieve'),
      );

      expect(outcome).toEqual({
        snippet: "curl 'https://api.acme.example/v1/accounts/account_id'",
        warnings: [],
      });
    },
  );

  it('keeps the snippet of a cookie API key, which writes no credential, whatever its variable', () => {
    const hostile = withReadEnv('api_key', 'BAD VAR');
    const securitySchemes = hostile.client.securitySchemes.map((scheme) =>
      scheme.name === 'HeaderKey'
        ? { ...scheme, apiKeyLocation: ParameterLocation.cookie }
        : scheme,
    );
    const outcome = httpSnippetService.renderCurlSnippet(
      { ...hostile, client: { ...hostile.client, securitySchemes } },
      locate('accounts', 'update'),
    );

    expect(outcome.warnings).toEqual([]);
    expect(outcome.snippet).not.toContain('X-Api-Key');
  });

  it('raises no credential finding for a document: false method', () => {
    const located = locate('accounts', 'update');

    expect(
      httpSnippetService.renderCurlSnippet(withReadEnv('api_key', 'BAD VAR'), {
        ...located,
        method: { ...located.method, isDocumented: false },
      }),
    ).toEqual({ snippet: null, warnings: [] });
  });

  it('turns curl globbing off for a base URL with a server template', () => {
    const environments = [{ name: 'production', baseUrl: 'https://{region}.acme.example/v1' }];
    const templated = { ...model, client: { ...model.client, environments } };

    expect(renderCurl('accounts', 'retrieve', templated)).toBe(
      [
        "curl 'https://{region}.acme.example/v1/accounts/account_id' \\",
        '    -g \\',
        `    -H 'Authorization: Bearer '"$ACME_BEARER_TOKEN"`,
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
      expect(snippet).not.toMatch(/My [A-Z]/u);
      const credentialLines = (snippet ?? '')
        .split('\n')
        .filter((line) => /Authorization|-u |X-Api-Key|api_key=/u.test(line));
      for (const line of credentialLines) {
        expect(line).toMatch(/"\$ACME_[A-Z_]+"/u);
      }
    }
  });

  it('writes the same snippets on a second run (P3)', () => {
    expect(renderCurl('accounts', 'update')).toBe(renderCurl('accounts', 'update'));
  });
});
