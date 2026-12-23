import { ModelNamingService } from '@stainlex/sdk-model';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PostmanAuthService } from './postman-auth.service.js';
import {
  apiKeyScheme,
  bearerScheme,
  buildAuthModel,
  buildConvertedAuthCollection,
  fixtureMethods,
  fixtureOptions,
  queryKeyScheme,
} from './postman-auth.spec-support.js';
import { PostmanEnvironmentService } from './postman-environment.service.js';
import { PostmanIdentityService } from './postman-identity.service.js';
import { PostmanSchemeAuthService } from './postman-scheme-auth.service.js';

/** A version 5 UUID. */
const uuidV5Pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

/** A credential-shaped value no output may ever hold. */
const sentinel = 'sk-live-SENTINEL-7f3a9c';

describe('PostmanEnvironmentService (F49, task 1407)', () => {
  const authService = new PostmanAuthService(
    new ModelNamingService(),
    new PostmanSchemeAuthService(),
  );
  const service = new PostmanEnvironmentService(authService, new PostmanIdentityService());
  const schemes = [apiKeyScheme, bearerScheme, queryKeyScheme];

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('writes one environment file per SDK environment', () => {
    const model = buildAuthModel(schemes, fixtureOptions, [
      { name: 'production', baseUrl: 'https://api.conformance.invalid' },
      { name: 'staging', baseUrl: 'https://staging.conformance.invalid' },
    ]);

    const environments = service.buildEnvironments(buildConvertedAuthCollection(), model);

    expect(environments.map(({ name }) => name)).toEqual(['production', 'staging']);
    expect(environments.map(({ values }) => values[0])).toEqual([
      { key: 'baseUrl', value: 'https://api.conformance.invalid', type: 'default', enabled: true },
      {
        key: 'baseUrl',
        value: 'https://staging.conformance.invalid',
        type: 'default',
        enabled: true,
      },
    ]);
    expect(environments[0]?.values.map(({ key }) => key)).toEqual([
      'baseUrl',
      'region',
      'apiKey',
      'bearerToken',
      'queryKey',
    ]);
    expect(
      environments.every(
        ({ _postman_variable_scope }) => _postman_variable_scope === 'environment',
      ),
    ).toBe(true);
    expect(environments[0]?.id).toMatch(uuidV5Pattern);
    expect(environments[0]?.id).not.toBe(environments[1]?.id);
    expect(service.buildEnvironments(buildConvertedAuthCollection(), model)[0]?.id).toBe(
      environments[0]?.id,
    );
  });

  it('writes one default environment from the first server when the SDK declares none', () => {
    const environments = service.buildEnvironments(
      buildConvertedAuthCollection(),
      buildAuthModel(schemes, fixtureOptions),
    );

    expect(environments).toHaveLength(1);
    expect(environments[0]?.name).toBe('default');
    expect(environments[0]?.values.slice(0, 2)).toEqual([
      {
        key: 'baseUrl',
        value: 'https://{{region}}.conformance.invalid',
        type: 'default',
        enabled: true,
      },
      { key: 'region', value: 'eu', type: 'default', enabled: true },
    ]);
  });

  it('writes every auth variable empty and secret', () => {
    const optionsWithValues = fixtureOptions.map((option) => ({
      ...option,
      example: sentinel,
      defaultValue: sentinel,
    }));
    const model = buildAuthModel(schemes, optionsWithValues);

    const [environment] = service.buildEnvironments(buildConvertedAuthCollection(), model);

    expect(environment?.values.slice(2)).toEqual([
      { key: 'apiKey', value: '', type: 'secret', enabled: true },
      { key: 'bearerToken', value: '', type: 'secret', enabled: true },
      { key: 'queryKey', value: '', type: 'secret', enabled: true },
    ]);
    expect(JSON.stringify(environment)).not.toContain(sentinel);
  });

  it('reads no process environment', () => {
    for (const { environmentVariable } of fixtureOptions) {
      vi.stubEnv(environmentVariable ?? '', sentinel);
    }
    vi.stubEnv('POSTMAN_API_KEY', sentinel);
    const model = buildAuthModel(schemes, fixtureOptions, [
      { name: 'production', baseUrl: 'https://api.conformance.invalid' },
    ]);
    const collection = buildConvertedAuthCollection();

    const notes = authService.applyAuth(collection, fixtureMethods, model);
    const environments = service.buildEnvironments(collection, model);

    const outputBytes = JSON.stringify([collection, environments, notes]);
    expect(outputBytes).not.toContain(sentinel);
    expect(outputBytes).toContain('{{apiKey}}');
  });

  it('keys environment IDs by the API as well as the environment name', () => {
    const model = buildAuthModel(schemes, fixtureOptions, [
      { name: 'production', baseUrl: 'https://api.conformance.invalid' },
    ]);
    const otherApi = buildConvertedAuthCollection();
    otherApi.info.name = 'Another API';

    const [first] = service.buildEnvironments(buildConvertedAuthCollection(), model);
    const [second] = service.buildEnvironments(otherApi, model);

    expect(first?.id).toBe(
      new PostmanIdentityService().deriveId('environment', 'Conformance auth/production'),
    );
    expect(second?.id).not.toBe(first?.id);
  });

  it('writes F10 URL templates as Postman variables and non-string values as text', () => {
    const collection = buildConvertedAuthCollection();
    collection.variable = [...(collection.variable ?? []), { key: 'port', value: 8443 }];
    const model = buildAuthModel(schemes, fixtureOptions, [
      { name: 'regional', baseUrl: 'https://{region}.conformance.invalid:{port}/{{kept}}' },
    ]);

    const [environment] = service.buildEnvironments(collection, model);

    expect(environment?.values.slice(0, 3)).toEqual([
      {
        key: 'baseUrl',
        value: 'https://{{region}}.conformance.invalid:{{port}}/{{kept}}',
        type: 'default',
        enabled: true,
      },
      { key: 'region', value: 'eu', type: 'default', enabled: true },
      { key: 'port', value: '8443', type: 'default', enabled: true },
    ]);
  });
});
