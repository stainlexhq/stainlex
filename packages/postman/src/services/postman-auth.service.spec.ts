import {
  CredentialRole,
  ModelNamingService,
  SecuritySchemeKind,
  type ISecuritySchemeModel,
} from '@stainlex/sdk-model';
import { describe, expect, it } from 'vitest';

import type { IPostmanCollection } from '../interfaces/i-postman-collection.js';
import type { IPostmanRequest } from '../interfaces/i-postman-request.js';
import type { TPostmanItem } from '../interfaces/i-postman-folder.js';
import { PostmanAuthService } from './postman-auth.service.js';
import { PostmanSchemeAuthService } from './postman-scheme-auth.service.js';
import {
  apiKeyScheme,
  bearerScheme,
  buildAuthModel,
  buildConvertedAuthCollection,
  buildCredentialOption,
  buildMethodEntry,
  fixtureMethods,
  fixtureOptions,
  queryKeyScheme,
} from './postman-auth.spec-support.js';

/** The request of the item at a dotted path in the `records` folder. */
function findRequest(collection: IPostmanCollection, methodPath: string): IPostmanRequest {
  const [folder] = collection.item;
  const items: readonly TPostmanItem[] =
    folder !== undefined && 'item' in folder ? folder.item : [];
  const found = items.find((item) => item.name === methodPath);
  if (found === undefined || 'item' in found || typeof found.request === 'string') {
    throw new Error(`no request ${methodPath}`);
  }
  return found.request;
}

describe('PostmanAuthService (F49, task 1407)', () => {
  const service = new PostmanAuthService(new ModelNamingService(), new PostmanSchemeAuthService());
  const fixtureModel = buildAuthModel([apiKeyScheme, bearerScheme, queryKeyScheme], fixtureOptions);

  it('puts the first credential scheme on the collection', () => {
    const collection = buildConvertedAuthCollection();

    const notes = service.applyAuth(collection, fixtureMethods, fixtureModel);

    expect(collection.auth).toEqual({
      type: 'apikey',
      apikey: [
        { key: 'key', value: 'X-Api-Key', type: 'string' },
        { key: 'value', value: '{{apiKey}}', type: 'string' },
        { key: 'in', value: 'header', type: 'string' },
      ],
    });
    expect(findRequest(collection, 'records.create')).not.toHaveProperty('auth');
    expect(notes).toEqual([]);
  });

  it('sets per-request auth where the first alternative differs', () => {
    const collection = buildConvertedAuthCollection();

    service.applyAuth(collection, fixtureMethods, fixtureModel);

    expect(findRequest(collection, 'records.search').auth).toEqual({
      type: 'apikey',
      apikey: [
        { key: 'key', value: 'api_key', type: 'string' },
        { key: 'value', value: '{{queryKey}}', type: 'string' },
        { key: 'in', value: 'query', type: 'string' },
      ],
    });
    expect(findRequest(collection, 'records.retrieve').auth).toEqual({
      type: 'bearer',
      bearer: [{ key: 'token', value: '{{bearerToken}}', type: 'string' }],
    });
  });

  it('writes noauth for security: []', () => {
    const collection = buildConvertedAuthCollection();
    const methods = [
      buildMethodEntry('records.list', []),
      buildMethodEntry('records.search', [[], [{ schemeName: 'QueryKey', scopes: [] }]]),
    ];

    service.applyAuth(collection, methods, fixtureModel);

    expect(findRequest(collection, 'records.list').auth).toEqual({ type: 'noauth' });
    expect(findRequest(collection, 'records.search').auth).toEqual({ type: 'noauth' });
  });

  it('names two API-key variables apart', () => {
    const adminScheme: ISecuritySchemeModel = {
      ...apiKeyScheme,
      name: 'admin',
      apiKeyName: 'X-Admin-Key',
    };
    const sameCamelCase = buildAuthModel(
      [apiKeyScheme, adminScheme],
      [buildCredentialOption('api_key', 'ApiKeyAuth'), buildCredentialOption('apiKey', 'admin')],
    );

    expect(
      service.listAuthVariables(fixtureModel, buildConvertedAuthCollection()).map(({ key }) => key),
    ).toEqual(['apiKey', 'bearerToken', 'queryKey']);
    expect(
      service
        .listAuthVariables(sameCamelCase, buildConvertedAuthCollection())
        .map(({ key }) => key),
    ).toEqual(['apiKeyApiKeyAuth', 'apiKeyAdmin']);
  });

  it('keeps the converter placeholder of a scheme no option supplies and raises one Note per variable', () => {
    const collection = buildConvertedAuthCollection();
    const unboundModel = buildAuthModel([], []);

    const notes = service.applyAuth(collection, fixtureMethods, unboundModel);

    expect(findRequest(collection, 'records.retrieve').auth).toEqual({
      type: 'bearer',
      bearer: [{ key: 'token', value: '{{bearerToken}}' }],
    });
    expect(findRequest(collection, 'records.create')).not.toHaveProperty('auth');
    expect(notes.map(({ code, severity, message }) => ({ code, severity, message }))).toEqual([
      expect.objectContaining({ code: 'Postman/AuthVariableUnbound', severity: 'note' }),
      expect.objectContaining({ code: 'Postman/AuthVariableUnbound', severity: 'note' }),
    ]);
    expect(notes[0]?.message).toContain('{{apiKey}}');
    expect(notes[1]?.message).toContain('{{bearerToken}}');
  });

  it('writes a custom Authorization keyword as an apikey header', () => {
    const collection = buildConvertedAuthCollection();
    const keywordModel = buildAuthModel(
      [{ ...bearerScheme, authKeyword: 'Token' }],
      [buildCredentialOption('bearer_token', 'BearerAuth')],
    );

    service.applyAuth(collection, fixtureMethods, keywordModel);

    expect(collection.auth).toEqual({
      type: 'apikey',
      apikey: [
        { key: 'key', value: 'Authorization', type: 'string' },
        { key: 'value', value: 'Token {{bearerToken}}', type: 'string' },
        { key: 'in', value: 'header', type: 'string' },
      ],
    });
  });

  it('writes oauth2 with its token URL, scopes and client credentials as variables', () => {
    const collection = buildConvertedAuthCollection();
    const oauthScheme: ISecuritySchemeModel = {
      ...bearerScheme,
      name: 'OAuth',
      kind: SecuritySchemeKind.oauth2,
      tokenUrl: 'https://auth.conformance.invalid/oauth/token',
      rootScopes: ['read', 'write'],
    };
    const oauthModel = buildAuthModel(
      [oauthScheme],
      [
        buildCredentialOption('client_id', 'OAuth', CredentialRole.clientId),
        buildCredentialOption('client_secret', 'OAuth', CredentialRole.clientSecret),
      ],
    );

    service.applyAuth(collection, fixtureMethods, oauthModel);

    expect(collection.auth).toEqual({
      type: 'oauth2',
      oauth2: [
        { key: 'scope', value: 'read write', type: 'string' },
        {
          key: 'accessTokenUrl',
          value: 'https://auth.conformance.invalid/oauth/token',
          type: 'string',
        },
        { key: 'grant_type', value: 'client_credentials', type: 'string' },
        { key: 'clientId', value: '{{clientID}}', type: 'string' },
        { key: 'clientSecret', value: '{{clientSecret}}', type: 'string' },
      ],
    });
  });

  it('names an auth variable apart from a collection variable', () => {
    const regionModel = buildAuthModel(
      [apiKeyScheme],
      [
        buildCredentialOption('region', 'ApiKeyAuth'),
        buildCredentialOption('region_2', 'ApiKeyAuth'),
      ],
    );

    expect(
      service.listAuthVariables(regionModel, buildConvertedAuthCollection()).map(({ key }) => key),
    ).toEqual(['region2', 'region22']);
  });

  it('gives an oauth2 request its own auth when its scopes differ from the collection', () => {
    const collection = buildConvertedAuthCollection();
    const oauthScheme: ISecuritySchemeModel = {
      ...bearerScheme,
      name: 'OAuth',
      kind: SecuritySchemeKind.oauth2,
      rootScopes: ['read'],
    };
    const oauthModel = buildAuthModel([oauthScheme], [buildCredentialOption('token', 'OAuth')]);
    const methods = [
      buildMethodEntry('records.list', [[{ schemeName: 'OAuth', scopes: ['read'] }]]),
      buildMethodEntry('records.search', [[{ schemeName: 'OAuth', scopes: ['read', 'admin'] }]]),
    ];

    service.applyAuth(collection, methods, oauthModel);

    expect(findRequest(collection, 'records.list')).not.toHaveProperty('auth');
    expect(findRequest(collection, 'records.search').auth).toEqual({
      type: 'oauth2',
      oauth2: [
        { key: 'scope', value: 'read admin', type: 'string' },
        { key: 'accessToken', value: '{{token}}', type: 'string' },
      ],
    });
  });

  it('notes a Basic role no option supplies and a Basic keyword Postman cannot send', () => {
    const basicScheme: ISecuritySchemeModel = {
      ...bearerScheme,
      name: 'Basic',
      kind: SecuritySchemeKind.basic,
      authKeyword: 'Credentials',
    };
    const basicModel = buildAuthModel(
      [basicScheme],
      [buildCredentialOption('username', 'Basic', CredentialRole.username)],
    );
    const collection = buildConvertedAuthCollection();

    const notes = service.applyAuth(collection, fixtureMethods, basicModel);

    expect(collection.auth).toEqual({
      type: 'basic',
      basic: [{ key: 'username', value: '{{username}}', type: 'string' }],
    });
    expect(notes.map(({ code, message }) => [code, message])).toEqual([
      ['Postman/AuthVariableUnbound', expect.stringContaining('{{apiKey}}') as string],
      ['Postman/AuthVariableUnbound', expect.stringContaining('{{bearerToken}}') as string],
      [
        'Postman/AuthVariableUnbound',
        expect.stringContaining('no client option for its password') as string,
      ],
      ['Postman/AuthKeywordUnsupported', expect.stringContaining('Credentials') as string],
    ]);
  });

  it('writes unencoded Basic credentials as an apikey Authorization header', () => {
    const basicScheme: ISecuritySchemeModel = {
      ...bearerScheme,
      name: 'Basic',
      kind: SecuritySchemeKind.basic,
      isBase64Disabled: true,
    };
    const basicModel = buildAuthModel(
      [basicScheme],
      [
        buildCredentialOption('username', 'Basic', CredentialRole.username),
        buildCredentialOption('password', 'Basic', CredentialRole.password),
      ],
    );
    const collection = buildConvertedAuthCollection();

    const notes = service.applyAuth(collection, fixtureMethods, basicModel);

    expect(collection.auth).toEqual({
      type: 'apikey',
      apikey: [
        { key: 'key', value: 'Authorization', type: 'string' },
        { key: 'value', value: 'Basic {{username}}:{{password}}', type: 'string' },
        { key: 'in', value: 'header', type: 'string' },
      ],
    });
    expect(notes.map(({ code }) => code)).not.toContain('Postman/AuthKeywordUnsupported');
  });
});
