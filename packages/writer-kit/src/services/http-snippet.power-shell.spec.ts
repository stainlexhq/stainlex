import { fileURLToPath } from 'node:url';

import {
  HttpMethod,
  type IReadmeExampleModel,
  type ISdkModel,
  RequestEncoding,
} from '@stainlex/sdk-model';
import { beforeAll, describe, expect, it } from 'vitest';

import { buildFixtureModel } from '../../test/fixture-model.js';
import { createHttpSnippetService } from '../code-snippet.module.js';
import type { ILocatedResourceMethod } from '../interfaces/i-located-resource-method.js';
import { parsePowerShell, powerShell, runPowerShell } from './power-shell.spec-support.js';

const fixtureDirectory = fileURLToPath(
  new URL('../../../../test/fixtures/snippets-http/', import.meta.url),
);
const httpSnippetService = createHttpSnippetService();
let model: ISdkModel;

beforeAll(async () => {
  model = await buildFixtureModel(fixtureDirectory, ['typescript']);
});

/** A JSON value a README example sends. */
type ParamValue = IReadmeExampleModel['params'][string];

/** Finds a top-level resource method, with its path. */
function locate(
  resourceName: string,
  methodName: string,
  sdkModel = model,
): ILocatedResourceMethod {
  const resource = sdkModel.resources.find(({ name }) => name === resourceName);
  const method = resource?.methods.find(({ name }) => name === methodName);
  if (method === undefined) {
    throw new Error(`no method ${resourceName}.${methodName}`);
  }
  return { resourcePath: [resourceName], method };
}

/** Writes a method's PowerShell snippet, which it must have. */
function render(resourceName: string, methodName: string, sdkModel = model): string {
  const located = locate(resourceName, methodName, sdkModel);
  const snippet = httpSnippetService.renderPowerShell(sdkModel, located);
  if (snippet === null) {
    throw new Error(`no snippet for ${resourceName}.${methodName}`);
  }
  return snippet;
}

/** Gives the model the README example of `accounts.update` with other values. */
function withUpdateParams(params: Readonly<Record<string, ParamValue>>): ISdkModel {
  const readmeExamples = model.readmeExamples.map((example) =>
    example.methodName === 'update' ? { ...example, params } : example,
  );
  return { ...model, readmeExamples };
}

describe('HttpSnippetService.renderPowerShell (M20 task 1571)', () => {
  it('writes a request with no body on one call, its credential read from the environment', () => {
    expect(render('accounts', 'retrieve')).toBe(
      [
        '$headers = @{',
        "    'Authorization' = 'Bearer ' + $env:ACME_BEARER_TOKEN",
        '}',
        "Invoke-RestMethod -Method Get -Uri 'https://api.acme.example/v1/accounts/account_id' -Headers $headers",
      ].join('\n'),
    );
  });

  it('renders a JSON body with ConvertTo-Json', () => {
    expect(render('accounts', 'create')).toBe(
      [
        '$headers = @{',
        "    'Authorization' = 'Basic ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($env:ACME_USERNAME + ':' + $env:ACME_PASSWORD))",
        '}',
        '$body = ConvertTo-Json -Depth 10 -InputObject ([ordered]@{',
        "    'name' = 'name'",
        '})',
        "Invoke-RestMethod -Method Post -Uri 'https://api.acme.example/v1/accounts' -Headers $headers -ContentType 'application/json; charset=utf-8' -Body $body",
      ].join('\n'),
    );
  });

  it('escapes a single quote in a path value', () => {
    const snippet = render('accounts', 'update');
    expect(snippet).toContain("-Uri 'https://api.acme.example/v1/accounts/it''s%20a*'");
  });

  it('reads an API key in the query after the literal URL', () => {
    expect(render('accounts', 'search')).toBe(
      "Invoke-RestMethod -Method Get -Uri ('https://api.acme.example/v1/accounts/search?q=a%20b&tags=x&tags=y&api_key=' + $env:ACME_QUERY_KEY)",
    );
  });

  it('writes a multipart body as -Form, its file by path', () => {
    const snippet = render('files', 'upload');
    expect(snippet).toContain("    'purpose' = '@/etc/passwd'\n");
    expect(snippet).toContain("    'file' = Get-Item -LiteralPath '/path/to/file'\n");
    expect(snippet).toMatch(/ -Form \$form$/);
    // Windows ships PowerShell 5.1, which has no -Form; only an upload says so.
    expect(snippet).toMatch(/^# Needs PowerShell 6\.1 or later$/m);
    expect(snippet?.startsWith('# Needs')).toBe(true);
    expect(render('accounts', 'update')).not.toContain('# Needs');
  });

  it('leaves out what curl leaves out, and a body whose names differ only in case', () => {
    const { method } = locate('accounts', 'retrieve');
    const hidden = { resourcePath: ['accounts'], method: { ...method, isDocumented: false } };
    expect(httpSnippetService.renderPowerShell(model, hidden)).toBeNull();
    const clashing = withUpdateParams({
      account_id: 'a',
      name: 'n',
      limits: { daily: 1, Daily: 2 },
    });
    expect(
      httpSnippetService.renderPowerShell(clashing, locate('accounts', 'update', clashing)),
    ).toBeNull();
  });

  it('sends a binary body from its file, and writes no GET with a body', () => {
    const upload = locate('files', 'upload');
    const binary = {
      ...upload,
      method: {
        ...upload.method,
        requestEncoding: RequestEncoding.binary,
        requestMediaType: 'image/png',
      },
    };
    expect(httpSnippetService.renderPowerShell(model, binary)).toMatch(
      / -InFile '\/path\/to\/file' -ContentType 'image\/png'$/,
    );
    const create = locate('accounts', 'create');
    const get = { ...create, method: { ...create.method, httpMethod: HttpMethod.get } };
    expect(httpSnippetService.renderPowerShell(model, get)).toBeNull();
  });

  it('writes the same snippets on a second run (P3)', () => {
    expect(render('accounts', 'update')).toBe(render('accounts', 'update'));
  });
});

// Skipped where neither PowerShell 7 nor Windows PowerShell is installed: nothing could run them.
describe.skipIf(powerShell === undefined)('the snippets, run by PowerShell (M20 task 1571)', () => {
  it('writes petstore snippets PowerShell parses, one for each method curl has one for', async () => {
    const petstore = await buildFixtureModel(
      fileURLToPath(new URL('../../../../test/fixtures/openapi/petstore-v3/', import.meta.url)),
      ['typescript'],
      'openapi.json',
    );
    const located = petstore.resources.flatMap(({ name, methods }) =>
      methods.map((method) => ({ resourcePath: [name], method })),
    );
    const isWritten = (snippet: string | null): snippet is string => snippet !== null;
    const snippets = located
      .map((method) => httpSnippetService.renderPowerShell(petstore, method))
      .filter(isWritten);
    const curls = located.map((method) => httpSnippetService.renderCurl(petstore, method));
    expect(snippets.length).toBeGreaterThan(0);
    expect(snippets).toHaveLength(curls.filter(isWritten).length);
    expect(parsePowerShell(snippets)).toBe('');
    expect(parsePowerShell(["$a = 'open"])).not.toBe('');
  }, 60_000);

  it('uses the same example values as curl', () => {
    const environment = { ACME_API_KEY: 'k$(1)' };
    const { call } = runPowerShell(render('accounts', 'update'), environment);
    const curl = httpSnippetService.renderCurl(model, locate('accounts', 'update')) ?? '';
    const curlBody = /-d '([\s\S]*)'$/.exec(curl)?.[1] ?? '';
    expect(JSON.parse(call.Body ?? '')).toEqual(JSON.parse(curlBody.replaceAll("'\\''", "'")));
    expect(call.Method).toBe('Put');
    expect(call.Headers).toEqual({ 'X-Api-Key': 'k$(1)' });
    expect(curl).toContain(call.Uri.replaceAll("'", "'\\''"));
  });

  it('keeps quotes, $(), backticks, ; and newlines literal wherever a value goes', () => {
    const run = 'New-Item canary -Force';
    const hostile = [
      `'; ${run}; '`,
      `$(${run})`,
      `"$(${run})"`,
      '`n `$ ``',
      `a\n${run}\nb`,
      `\u2019; ${run}; \u2018 \u201A \u201B`,
      `' + $(${run}) + '`,
      `'}); ${run}; #`,
      `$env:PATH $\{x} @(1) \\ "`,
    ];
    for (const text of hostile) {
      const sdkModel = withUpdateParams({
        account_id: text,
        name: text,
        limits: { [text]: [text] },
      });
      const { call, hasCanary } = runPowerShell(render('accounts', 'update', sdkModel));
      expect(JSON.parse(call.Body ?? '')).toEqual({ name: text, limits: { [text]: [text] } });
      expect(decodeURIComponent(call.Uri)).toBe(`https://api.acme.example/v1/accounts/${text}`);
      expect(hasCanary).toBe(false);
    }
  }, 120_000);

  it('keeps a header name, an auth keyword and a base URL literal', () => {
    const hostile = "x'; New-Item canary; '$(New-Item canary)`";
    const environments = [{ name: 'production', baseUrl: `https://h/${hostile}` }];
    const securitySchemes = model.client.securitySchemes.map((scheme) => ({
      ...scheme,
      apiKeyName: scheme.apiKeyName === null ? null : hostile,
      authKeyword: hostile,
    }));
    const client = { ...model.client, environments, securitySchemes };
    const sdkModel = { ...model, client };
    const update = runPowerShell(render('accounts', 'update', sdkModel), { ACME_API_KEY: 'v' });
    expect(update.call.Headers).toEqual({ [hostile]: 'v' });
    expect(update.call.Uri.startsWith(`https://h/${hostile}/`)).toBe(true);
    const environment = { ACME_BEARER_TOKEN: 't' };
    const retrieve = runPowerShell(render('accounts', 'retrieve', sdkModel), environment);
    expect(retrieve.call.Headers).toEqual({ Authorization: `${hostile} t` });
    expect([update.hasCanary, retrieve.hasCanary]).toEqual([false, false]);
  });

  it('sends a list of one, a null, numbers and nesting past ten levels as JSON', () => {
    const deep = Array.from({ length: 13 }).reduce<ParamValue>((inner) => ({ in: inner }), 'end');
    const limits = {
      list: [1],
      empty: [],
      none: null,
      flag: false,
      numbers: [-1.5, 3000000000],
      deep,
    };
    const sdkModel = withUpdateParams({ account_id: 'a', name: 'n', limits });
    const { call } = runPowerShell(render('accounts', 'update', sdkModel));
    expect(JSON.parse(call.Body ?? '')).toEqual({ name: 'n', limits });
  });

  it('encodes basic credentials, and sends an upload’s parts', () => {
    const environment = { ACME_USERNAME: 'jané', ACME_PASSWORD: "p'$" };
    const { call } = runPowerShell(render('accounts', 'create'), environment);
    const encoded = Buffer.from("jané:p'$").toString('base64');
    expect(call.Headers).toEqual({ Authorization: `Basic ${encoded}` });
    const upload = runPowerShell(render('files', 'upload'), { ACME_BEARER_TOKEN: 't' });
    expect(upload.call.Form).toEqual({ purpose: '@/etc/passwd', file: '/path/to/file' });
  });
});
