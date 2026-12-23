import {
  DiagnosticCollector,
  diagnosticCatalogue,
  DiagnosticSeverity,
} from '@stainlex/diagnostics';
import type { IOpenApiDocument, IOpenApiServer } from '@stainlex/openapi';
import { describe, expect, it } from 'vitest';

import type { IAuthGuessInput } from '../interfaces/i-auth-guess-input.js';
import { createTestBootstrapModule, noPositions } from './bootstrap.spec-support.js';

const { authGuessService } = createTestBootstrapModule();

/** The names the stand-in client already uses, which a real target's profile refuses. */
const usedOptionNames = ['timeout', 'environment', 'bearer_auth'];

/** An input with no enabled target, over a client that uses `usedOptionNames`. */
const noInput: IAuthGuessInput = {
  org: null,
  collector: new DiagnosticCollector(diagnosticCatalogue),
  positions: noPositions,
  targets: [],
  isClientOptionNameFree: (optionName) => !usedOptionNames.includes(optionName),
};

/** Builds a document with the schemes and servers given. */
function documentOf(
  title: string,
  schemes: NonNullable<IOpenApiDocument['components']>['securitySchemes'] = {},
  servers: IOpenApiServer[] = [],
): IOpenApiDocument {
  return { openapi: '3.1.0', info: { title }, components: { securitySchemes: schemes }, servers };
}

const apiKeyScheme = { type: 'apiKey', in: 'header', name: 'X-Api-Key' };

describe('AuthGuessService', () => {
  it('derives SWAGGER_PETSTORE_API_KEY from the title', () => {
    const guess = authGuessService.guess(
      documentOf('Swagger Petstore', { api_key: apiKeyScheme }),
      noInput,
    );

    expect(guess.clientOptions.get('api_key')).toEqual({
      type: 'string',
      read_env: 'SWAGGER_PETSTORE_API_KEY',
      auth: { security_scheme: 'api_key', role: 'value' },
    });
  });

  it('lets --org acme give ACME_API_KEY', () => {
    const guess = authGuessService.guess(
      documentOf('Swagger Petstore', { api_key: apiKeyScheme }),
      { ...noInput, org: 'acme' },
    );

    expect(guess.clientOptions.get('api_key')?.read_env).toBe('ACME_API_KEY');
  });

  it('keeps a relative server as written and Notes it, but not an absolute or protocol-relative one', () => {
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const servers = [
      { url: '/api/v3', description: 'Relative' },
      { url: 'https://{region}.example.com/v1', description: 'Templated' },
      { url: '//cdn.example.com', description: 'Protocol relative' },
    ];

    const guess = authGuessService.guess(documentOf('Acme', {}, servers), {
      ...noInput,
      collector,
    });

    expect(guess.environments.get('relative')).toBe('/api/v3');
    expect([...guess.relativeEnvironments]).toEqual(['relative']);
    expect(collector.list()).toMatchObject([
      { code: 'Init/RelativeServerUrl', severity: DiagnosticSeverity.note },
    ]);
  });

  it('names undescribed servers environment_1 and environment_2, the first the default', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', {}, [{ url: 'https://a.example.com' }, { url: 'https://b.example.com' }]),
      noInput,
    );

    expect([...guess.environments]).toEqual([
      ['environment_1', 'https://a.example.com'],
      ['environment_2', 'https://b.example.com'],
    ]);
  });

  it('names a described server from its description and keeps the spec order', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', {}, [
        { url: 'https://z.example.com', description: 'Production' },
        { url: 'https://a.example.com', description: 'Sandbox EU' },
      ]),
      noInput,
    );

    expect([...guess.environments.keys()]).toEqual(['production', 'sandbox_eu']);
  });

  it('gives Basic username and password options', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', { basic: { type: 'http', scheme: 'Basic' } }),
      noInput,
    );

    expect(Object.fromEntries(guess.clientOptions)).toEqual({
      basic_username: {
        type: 'string',
        read_env: 'ACME_BASIC_USERNAME',
        auth: { security_scheme: 'basic', role: 'username' },
      },
      basic_password: {
        type: 'string',
        read_env: 'ACME_BASIC_PASSWORD',
        auth: { security_scheme: 'basic', role: 'password' },
      },
    });
  });

  it('gives OAuth2 client credentials client_id and client_secret options', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', {
        oauth: { type: 'oauth2', flows: { clientCredentials: { tokenUrl: '/t' } } },
      }),
      noInput,
    );

    expect([...guess.clientOptions.values()].map((option) => option.auth?.role)).toEqual([
      'client_id',
      'client_secret',
    ]);
  });

  it('gives an OAuth2 flow that generates nothing a single value option', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', {
        oauth: { type: 'oauth2', flows: { implicit: { authorizationUrl: '/a' } } },
      }),
      noInput,
    );

    expect([...guess.clientOptions.keys()]).toEqual(['oauth']);
  });

  it('lists schemes in code-point order, so B comes before a', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', { a: apiKeyScheme, B: apiKeyScheme }),
      noInput,
    );

    expect([...guess.clientOptions.keys()]).toEqual(['b', 'a']);
  });

  it('suffixes an option name an earlier scheme took', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', { ApiKey: apiKeyScheme, api_key: apiKeyScheme }),
      noInput,
    );

    expect([...guess.clientOptions.keys()]).toEqual(['api_key', 'api_key_2']);
  });

  it('writes the newest verified top-level and per-target editions, never an unverified go one', () => {
    const guess = authGuessService.guess(documentOf('Acme'), {
      ...noInput,
      targets: ['typescript', 'go', 'unknown-target'],
    });

    expect(guess.editions).toEqual({
      topLevel: '2026-05-06',
      byTarget: [
        { target: 'typescript', edition: 'typescript.2025-10-10' },
        { target: 'go', edition: 'go.2025-10-08' },
      ],
    });
  });

  it('gives a bearer scheme one value option', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', { bearer: { type: 'http', scheme: 'bearer' } }),
      noInput,
    );

    expect(Object.fromEntries(guess.clientOptions)).toEqual({
      bearer: {
        type: 'string',
        read_env: 'ACME_BEARER',
        auth: { security_scheme: 'bearer', role: 'value' },
      },
    });
  });

  it('gives a server variable the client already uses _value, then _2', () => {
    const servers = [
      { url: 'https://{environment}.api.com', variables: { environment: { default: 'prod' } } },
    ];

    const guess = authGuessService.guess(documentOf('Acme', {}, servers), noInput);

    expect([...guess.clientOptions.keys()]).toEqual(['environment_value']);
    expect(guess.clientOptions.get('environment_value')?.server_variable).toBe('environment');
    expect(guess.clientOptions.get('environment_value')?.read_env).toBe('ACME_ENVIRONMENT_VALUE');
  });

  it('gives a scheme named like a client member _value, and numbers a repeat', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', { timeout: apiKeyScheme, Timeout: apiKeyScheme }),
      noInput,
    );

    expect([...guess.clientOptions.keys()]).toEqual(['timeout_value', 'timeout_value_2']);
  });

  it('keeps integer-like names in the order they were named, not numeric order', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', { '2': apiKeyScheme, '10': apiKeyScheme }),
      noInput,
    );

    expect([...guess.clientOptions.keys()]).toEqual(['10', '2']);
  });

  it('suffixes _value onto the option of a scheme named like its client helper', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', { BearerAuth: { type: 'http', scheme: 'bearer' } }),
      noInput,
    );

    expect(Object.fromEntries(guess.clientOptions)).toEqual({
      bearer_auth_value: {
        type: 'string',
        read_env: 'ACME_BEARER_AUTH_VALUE',
        auth: { security_scheme: 'BearerAuth', role: 'value' },
      },
    });
  });

  it('gives a $ref scheme one value option', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', { shared: { $ref: '#/components/securitySchemes/other' } }),
      noInput,
    );

    expect(guess.clientOptions.get('shared')?.auth).toEqual({
      security_scheme: 'shared',
      role: 'value',
    });
  });

  it('is not caught out by a scheme named constructor', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', { constructor: apiKeyScheme }),
      noInput,
    );

    expect([...guess.clientOptions.keys()]).toEqual(['constructor']);
  });

  it('suffixes the position onto a repeated server description', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', {}, [
        { url: 'https://a.example.com', description: 'Production' },
        { url: 'https://b.example.com', description: 'Production' },
      ]),
      noInput,
    );

    expect([...guess.environments.keys()]).toEqual(['production', 'production_2']);
  });

  it('fills a templated server URL with a server_variable option from its variables', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', {}, [
        {
          url: 'https://{region}.example.com/{version}',
          variables: { region: { default: 'eu', enum: ['eu', 'us'], description: 'The region.' } },
        },
      ]),
      noInput,
    );

    expect(Object.fromEntries(guess.environments)).toEqual({
      environment_1: 'https://{region}.example.com/{version}',
    });
    expect(Object.fromEntries(guess.clientOptions)).toEqual({
      region: {
        type: 'string',
        read_env: 'ACME_REGION',
        server_variable: 'region',
        default: 'eu',
        description: 'The region.',
      },
      version: { type: 'string', read_env: 'ACME_VERSION', server_variable: 'version' },
    });
  });

  it('writes one option for a variable two servers share, the first definition winning', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', {}, [
        { url: 'https://{region}.a.example.com', variables: { region: { default: 'eu' } } },
        { url: 'https://{region}.b.example.com', variables: { region: { default: 'us' } } },
      ]),
      noInput,
    );

    expect([...guess.clientOptions.keys()]).toEqual(['region']);
    expect(guess.clientOptions.get('region')?.default).toBe('eu');
  });

  it('orders astral scheme names by code point, not UTF-16 unit', () => {
    const guess = authGuessService.guess(
      documentOf('Acme', { '\u{1F600}': apiKeyScheme, Ａ: apiKeyScheme }),
      noInput,
    );

    expect([...guess.clientOptions.values()].map((option) => option.auth?.security_scheme)).toEqual(
      ['\uFF21', '\u{1F600}'],
    );
  });

  it('gives byte-identical results on two runs', () => {
    const document = documentOf('Acme', { a: apiKeyScheme }, [{ url: 'https://a.example.com' }]);

    expect(JSON.stringify(authGuessService.guess(document, noInput))).toBe(
      JSON.stringify(authGuessService.guess(document, noInput)),
    );
  });
});
