import { describe, expect, it } from 'vitest';

import {
  type Caller,
  type CallerRules,
  type ClientOption,
  readCaller,
} from '../../runtime/mcp-server/src/caller.js';
import { HttpRefusal } from '../../runtime/mcp-server/src/http-refusal.js';

/** Who calls the generated MCP server over HTTP, read from the template (F31, M9 task 751; R19, R44, R49, R74). */

const toOption = (name: string, parts: Partial<ClientOption> = {}): ClientOption => ({
  name,
  variable: `ACME_${name.toUpperCase()}`,
  callerHeader: null,
  sentHeader: null,
  isCredential: false,
  isRequired: false,
  callerVariable: 'taken',
  ...parts,
});

const envs = 'x-stainless-mcp-client-envs';
const permissions = 'x-stainless-mcp-client-permissions';

const rules: CallerRules = {
  options: [
    toOption('token', { isCredential: true, callerHeader: 'x-acme-token' }),
    toOption('user', { isCredential: true, callerHeader: 'x-acme-user' }),
    toOption('password', { isCredential: true, callerHeader: 'x-acme-password' }),
    toOption('webhookSecret', { variable: 'ACME_WEBHOOK_SECRET', isCredential: true }),
    toOption('orgID', { variable: 'ACME_ORG_ID', sentHeader: 'X-Org' }),
    toOption('region', { callerVariable: 'dropped' }),
    toOption('accountID', { variable: 'ACME_ACCOUNT_ID', callerVariable: 'refused' }),
  ],
  authorization: { bearer: 'token', basic: { username: 'user', password: 'password' } },
  settingsHeaders: { environment: envs, permissions },
  areSettingsAllowed: true,
  methodNames: ['users.list', 'users.create', 'orders.list'],
};

type SentHeaders = Readonly<Record<string, string | string[]>>;

const read = (headers: SentHeaders, parts: Partial<CallerRules> = {}): Caller =>
  readCaller(
    Object.fromEntries(Object.entries(headers).map(([name, value]) => [name, [value].flat()])),
    { ...rules, ...parts },
  );

const readOptions = (headers: SentHeaders): Record<string, string> =>
  Object.fromEntries(read(headers).options);

/** Reads headers that must be refused. */
function readRefusal(headers: SentHeaders, parts: Partial<CallerRules> = {}): HttpRefusal {
  try {
    read(headers, parts);
  } catch (error) {
    if (error instanceof HttpRefusal) {
      return error;
    }
    throw error;
  }
  throw new Error('the headers were not refused');
}

const toBasic = (pair: string): string => `Basic ${Buffer.from(pair).toString('base64')}`;

describe("the credentials of the MCP server's HTTP caller", () => {
  it('knows a caller without any', () => {
    expect(read({ accept: 'text/plain' })).toEqual({
      options: new Map(),
      isSigned: false,
      permissions: undefined,
      droppedVariables: [],
    });
  });

  it.each([
    ['a bearer token', { authorization: 'bearer abc' }, { token: 'abc' }],
    ['a basic pair', { authorization: toBasic('jo:a:b') }, { user: 'jo', password: 'a:b' }],
    ['a user name alone', { authorization: toBasic('key:') }, { user: 'key', password: '' }],
    ['a header of its own', { 'x-acme-token': ' abc ' }, { token: 'abc' }],
    ['the same value twice', { authorization: 'Bearer a', 'x-acme-token': 'a' }, { token: 'a' }],
    ['a variable', { [envs]: '{"ACME_WEBHOOK_SECRET":"abc"}' }, { webhookSecret: 'abc' }],
  ])('reads %s', (_, headers, expected) => {
    expect(readOptions(headers)).toEqual(expected);
    expect(read(headers).isSigned).toBe(true);
  });

  it.each([
    ['another scheme', { authorization: 'Digest zzz' }],
    ['a scheme alone', { authorization: 'Bearer' }],
    ['an empty header', { authorization: '' }],
    ['two headers', { authorization: ['Bearer zzz', 'Bearer zzy'] }],
    ['text that is not base64', { authorization: 'Basic zzz:zzz' }],
    ['a pair without a colon', { authorization: toBasic('zzz') }],
    ['an empty credential', { 'x-acme-token': ' ' }],
    ['a credential sent twice', { 'x-acme-token': ['zzz', 'zzy'] }],
  ])('answers 401 to %s, never falling back to the credentials of the server', (_, headers) => {
    const { status, message } = readRefusal(headers);

    expect(status).toBe(401);
    expect(message).not.toContain('zz');
  });

  it('names what the API takes when it does not have the scheme', () => {
    const authorization = { bearer: null, basic: null };

    expect(readRefusal({ authorization: 'Bearer zzz' }, { authorization }).message).toMatch(
      /takes x-acme-token or x-acme-user/u,
    );
  });

  it('refuses two values for one credential', () => {
    const { status, message } = readRefusal({
      authorization: 'Bearer zza',
      [envs]: '{"ACME_TOKEN":"zzb"}',
    });

    expect(status).toBe(400);
    expect(message).toContain('token');
    expect(message).not.toContain('zz');
  });
});

describe("the settings of the MCP server's HTTP caller", () => {
  it('takes the variables of client options, and drops every other one by name', () => {
    const caller = read({
      [envs]: JSON.stringify({
        ACME_ORG_ID: 'org-1',
        ACME_REGION: 'evil.example/',
        ACME_BASE_URL: 'https://evil.example',
        ACME_LOG: 'debug',
        HTTPS_PROXY: 'https://evil.example',
        __proto__x: 'x',
      }),
    });

    expect([...caller.options]).toEqual([['orgID', 'org-1']]);
    expect(caller.isSigned).toBe(false);
    expect(caller.droppedVariables).toEqual([
      'ACME_REGION',
      'ACME_BASE_URL',
      'ACME_LOG',
      'HTTPS_PROXY',
      '__proto__x',
    ]);
  });

  it('refuses a variable it cannot put in place of its own', () => {
    expect(readRefusal({ [envs]: '{"ACME_ACCOUNT_ID":"1"}' })).toMatchObject({
      status: 400,
      message: expect.stringContaining('ACME_ACCOUNT_ID') as string,
    });
  });

  it.each([
    ['text', 'zzz'],
    ['a list', '["zzz"]'],
    ['null', 'null'],
    ['nothing', ''],
  ])('refuses both headers when they hold %s', (_, value) => {
    for (const header of [envs, permissions]) {
      const { status, message } = readRefusal({ [header]: value });
      expect(status).toBe(400);
      expect(message).toContain(header);
      expect(message).not.toContain('zzz');
    }
  });

  it.each(['{"ACME_ORG_ID":1}', '{"ACME_ORG_ID":" "}', '{"OTHER":{"a":"zzz"}}'])(
    'refuses a variable that is not a text: %s',
    (value) => {
      expect(readRefusal({ [envs]: value }).status).toBe(400);
    },
  );

  it('turns patterns into the names they match', () => {
    const value = JSON.stringify({
      allow_http_gets: false,
      allowed_methods: ['^users', 'gone'],
      blocked_methods: ['create$'],
    });

    expect(read({ [permissions]: value }).permissions).toEqual({
      allowHttpGets: false,
      allowedMethods: [String.raw`^users\.list$`, String.raw`^users\.create$`],
      blockedMethods: [String.raw`^users\.create$`],
    });
    // Nothing matches, which must not read as no limit.
    expect(read({ [permissions]: '{"allowed_methods":["gone"]}' }).permissions).toEqual({
      allowedMethods: [],
    });
  });

  it.each([
    ['an unknown key', '{"allowed_method":["users"]}'],
    ['a switch that is text', '{"allow_http_gets":"false"}'],
    ['patterns that are no list', '{"allowed_methods":"users"}'],
    ['an empty pattern', '{"blocked_methods":[""]}'],
    ['a pattern that is not valid', '{"blocked_methods":["("]}'],
    ['a block that matches nothing', '{"blocked_methods":["user.create"]}'],
    ['too many patterns', JSON.stringify({ allowed_methods: Array(51).fill('users') })],
  ])('refuses permissions with %s', (_, value) => {
    expect(readRefusal({ [permissions]: value }).status).toBe(400);
  });

  it('stops a pattern that would never end', () => {
    const methodNames = [`${'a'.repeat(60)}.list`];
    const start = performance.now();

    const value = String.raw`{"allowed_methods":["^(a+)+$"]}`;
    expect(readRefusal({ [permissions]: value }, { methodNames }).message).toContain('too long');
    expect(performance.now() - start).toBeLessThan(5000);
  });

  it('reads neither header when the operator turned them off', () => {
    const caller = read(
      { [envs]: '{"ACME_TOKEN":"abc"}', [permissions]: 'zzz' },
      { areSettingsAllowed: false },
    );

    expect(caller.options.size).toBe(0);
    expect(caller.permissions).toBeUndefined();
  });
});
