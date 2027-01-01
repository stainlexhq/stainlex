import { describe, expect, it } from 'vitest';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IImportSite } from '../interfaces/i-import-site.js';
import type { IMappedValue } from '../interfaces/i-mapped-value.js';
import type { IRunscopeAuth } from '../interfaces/i-runscope-auth.js';
import { SecretSentinelScanner } from '../test-support/secret-sentinel.spec-support.js';
import { authMapper } from './runscope-mapper.spec-support.js';

const authSite: IImportSite = { testName: 'checkout', stepIndex: 0, sourcePath: '/steps/0/auth' };
const sentinels = new SecretSentinelScanner(2);
const [password = '', secondSecret = ''] = sentinels.values;
const map = (auth: IRunscopeAuth | undefined): IMappedValue<Record<string, string>> =>
  authMapper.mapAuth(auth, authSite, 'checkout step 0');

describe('RunscopeAuthMapperService (mapping page section 7)', () => {
  it('maps Basic auth to an Authorization header built from an env reference, exact with an action', () => {
    const mapped = map({ auth_type: 'basic', username: 'env-user', password });
    expect(mapped.value).toEqual({
      Authorization: 'Basic {{env.RUNSCOPE_CHECKOUT_STEP_0_BASIC_AUTH}}',
    });
    expect(mapped.items).toHaveLength(1);
    expect(mapped.items[0]).toMatchObject({
      sourcePath: '/steps/0/auth',
      conversion: ImportConversion.exact,
    });
    expect(mapped.items[0]?.action).toContain('RUNSCOPE_CHECKOUT_STEP_0_BASIC_AUTH');
    expect(mapped.items[0]?.reason).not.toContain('UNCONFIRMED');
  });

  it('maps Basic auth built from variables to basicAuth with the templates, exact with no action', () => {
    const mapped = authMapper.mapStepAuth(
      { auth_type: 'basic', username: '{{ownerMail}}', password: '{{ownerCode}}' },
      authSite,
      'checkout step 0',
    );
    expect(mapped.value).toEqual({
      basicAuth: { username: '{{ownerMail}}', password: '{{ownerCode}}' },
    });
    expect(mapped.items).toHaveLength(1);
    expect(mapped.items[0]).toMatchObject({ conversion: ImportConversion.exact, action: null });
  });

  it('keeps literal Basic credentials on a step as an env-read header', () => {
    const mapped = authMapper.mapStepAuth(
      { auth_type: 'basic', username: 'env-user', password },
      authSite,
      'checkout step 0',
    );
    expect(mapped.value).toEqual({
      headers: { Authorization: 'Basic {{env.RUNSCOPE_CHECKOUT_STEP_0_BASIC_AUTH}}' },
    });
    expect(sentinels.scanTexts([JSON.stringify(mapped)])).toEqual([]);
  });

  it('never writes a Basic password', () => {
    const mapped = map({ auth_type: 'basic', username: 'env-user', password });
    expect(sentinels.scanTexts([JSON.stringify(mapped)])).toEqual([]);
    expect(JSON.stringify(mapped)).not.toContain('env-user');
  });

  it('reports OAuth 2.0 as manual: fetch the token in an earlier step', () => {
    const mapped = map({ auth_type: 'oauth2', access_token: password });
    expect(mapped.value).toBeNull();
    expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
    expect(mapped.items[0]?.action).toContain('earlier request step');
    expect(sentinels.scanTexts([JSON.stringify(mapped)])).toEqual([]);
  });

  it('reports OAuth 1.0 as manual: not supported', () => {
    const mapped = map({
      auth_type: 'oauth1',
      consumer_secret: password,
      token_secret: secondSecret,
    });
    expect(mapped.value).toBeNull();
    expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
    expect(mapped.items[0]?.reason).toContain('OAuth 1.0 is not supported');
    expect(sentinels.scanTexts([JSON.stringify(mapped)])).toEqual([]);
  });

  it('reports client certificates as manual: not supported', () => {
    const mapped = map({ auth_type: 'client_certificate' });
    expect(mapped.value).toBeNull();
    expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
    expect(mapped.items[0]?.reason).toBe(
      'Client certificates are not supported. Credentials are never copied.',
    );
  });

  it('reports an auth type not on the mapping page with the type found', () => {
    const mapped = map({ auth_type: 'digest', password });
    expect(mapped.items[0]?.conversion).toBe(ImportConversion.manual);
    expect(mapped.items[0]?.reason).toContain('"digest"');
    expect(sentinels.scanTexts([JSON.stringify(mapped)])).toEqual([]);
  });

  it('maps an absent or empty auth to nothing', () => {
    expect(map(undefined)).toEqual({ value: null, items: [] });
    expect(map({})).toEqual({ value: null, items: [] });
  });
});
