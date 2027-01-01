import { NewMemberRole } from '@stainlex/status';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { IOpenIdConnectRule } from '../interfaces/i-open-id-connect-rule.js';
import type { ISignInAttempt } from '../interfaces/i-sign-in-attempt.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';
import {
  FakeIssuer,
  type IFakeIssuerFaults,
  testClient,
} from '../test-support/fake-issuer.spec-support.js';
import {
  adminUrl,
  random,
  secretSource,
  SignInWorld,
} from '../test-support/sign-in-world.spec-support.js';
import { until } from '../test-support/tick-world.spec-support.js';
import { GoogleRuleService } from './google-rule.service.js';
import { MemberMatchService } from './member-match.service.js';
import { MemberService } from './member.service.js';
import { MicrosoftRuleService } from './microsoft-rule.service.js';
import { OpenIdConnectSignInMethod } from './openid-connect.sign-in-method.js';
import { OtherProviderRuleService } from './other-provider-rule.service.js';

const app = {
  clientId: testClient.id,
  clientSecret: testClient.secret,
  newMembers: NewMemberRole.viewer,
};
const tenantId = '11111111-2222-3333-4444-555555555555';
const otherTenantId = '99999999-2222-3333-4444-555555555555';
const personalAccountsTenantId = '9188040d-6c67-4c5b-b112-36a304b66dad';
const googleClaims = { hd: 'example.com', email: 'anna@example.com', email_verified: true };
const microsoftClaims = { tid: tenantId, oid: 'oid-1', sub: 'pairwise-1', name: 'Anna' };
const notGenuine = { code: 'signInRefused', refusal: 'answerNotGenuine' };
const notAllowed = { code: 'signInRefused', refusal: 'notAllowed' };
const invalid = { code: 'Status/SignInMethodInvalid' };

const googleRule = new GoogleRuleService({ ...app, domain: 'example.com' });
const microsoftRule = new MicrosoftRuleService({ ...app, tenantId });

/** @returns the rule of a provider like Okta. */
function createOtherRule(issuer = 'https://acme.okta.example.com'): OtherProviderRuleService {
  return new OtherProviderRuleService({ ...app, name: 'Okta', issuer });
}

const issuers: FakeIssuer[] = [];

afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(issuers.splice(0).map((issuer) => issuer.close()));
});

/** Starts an issuer that plays the one of a rule. */
async function openIssuer(
  rule: IOpenIdConnectRule,
  faults: IFakeIssuerFaults = {},
): Promise<FakeIssuer> {
  const issuer = await FakeIssuer.open(rule.issuer);
  issuer.faults = faults;
  issuers.push(issuer);
  return issuer;
}

/** @returns the method under test, which can reach the fake issuer and nothing else. */
function createMethod(
  rule: IOpenIdConnectRule,
  issuer: FakeIssuer,
  clientSecret: string = testClient.secret,
): OpenIdConnectSignInMethod {
  return new OpenIdConnectSignInMethod(rule, testClient.id, clientSecret, issuer.fetch);
}

/** @returns an attempt as `SignInAttemptService` makes one. */
function createAttempt(rule: IOpenIdConnectRule): ISignInAttempt {
  return {
    token: secretSource.createSecret(),
    codeVerifier: secretSource.createSecret(),
    nonce: secretSource.createSecret(),
    returnAddress: `${adminUrl}/sign-in/${rule.methodName}/return`,
    emailAddress: null,
  };
}

/** Signs in once, from the button to the identity. */
async function signIn(
  rule: IOpenIdConnectRule,
  faults: IFakeIssuerFaults = {},
): Promise<ISignInIdentity> {
  const issuer = await openIssuer(rule, faults);
  const method = createMethod(rule, issuer);
  const attempt = createAttempt(rule);
  return method.finish(attempt, issuer.authorize(await method.start(attempt)));
}

describe('OpenIdConnectSignInMethod with Google (F50, task 1756)', () => {
  it('signs in a person of the Workspace domain', async () => {
    const claims = { ...googleClaims, name: 'Anna' };

    await expect(signIn(googleRule, { claims })).resolves.toEqual({
      issuer: 'https://accounts.google.com',
      subject: 'subject-1',
      name: 'Anna',
      email: 'anna@example.com',
    });
  });

  it('refuses another Workspace domain and a missing hd', async () => {
    const domains = ['evil.example', 'example.com.evil.example', '', true, ['example.com']];

    for (const hd of [...domains, undefined]) {
      // The address is of our domain, as anyone can have it on a Google account of their own.
      const claims = { ...googleClaims, hd };
      await expect(signIn(googleRule, { claims }), String(hd)).rejects.toMatchObject(notAllowed);
    }
  });

  it('refuses a domain that is none', () => {
    for (const domain of ['', '*', 'com', '@example.com', 'https://example.com']) {
      expect(() => new GoogleRuleService({ ...app, domain }), domain).toThrow(
        expect.objectContaining(invalid),
      );
    }
  });
});

describe('OpenIdConnectSignInMethod with Microsoft (F50, task 1756)', () => {
  it('refuses common, organizations and another tenant', async () => {
    const shared = ['common', 'organizations', 'consumers', personalAccountsTenantId];
    for (const name of [...shared, '', 'example.com', `${tenantId}/../common`]) {
      expect(() => new MicrosoftRuleService({ ...app, tenantId: name }), name).toThrow(
        expect.objectContaining(invalid),
      );
    }

    const otherIssuer = `https://login.microsoftonline.com/${otherTenantId}/v2.0`;
    await expect(
      signIn(microsoftRule, { claims: { ...microsoftClaims, tid: otherTenantId } }),
    ).rejects.toMatchObject(notAllowed);
    await expect(
      signIn(microsoftRule, { claims: { ...microsoftClaims, iss: otherIssuer } }),
    ).rejects.toMatchObject(notGenuine);
  });

  it('refuses the shared description of Microsoft, which the library would take', async () => {
    const describedIssuer = 'https://login.microsoftonline.com/{tenantid}/v2.0';

    await expect(
      signIn(microsoftRule, { claims: microsoftClaims, describedIssuer }),
    ).rejects.toMatchObject(invalid);
  });

  it('stores no email from Microsoft', async () => {
    const world = await SignInWorld.open();
    try {
      await world.addMember({ id: 'boss', email: 'boss@example.com', role: 'owner' });
      const claims = { ...microsoftClaims, email: 'boss@example.com', email_verified: true };
      const identity = await signIn(microsoftRule, { claims });
      const matches = new MemberMatchService(
        world.store,
        new MemberService(world.store.reader, random),
        world.clock,
        random,
      );
      const memberId = await matches.match(identity, NewMemberRole.viewer);

      expect(identity).toEqual({
        issuer: `https://login.microsoftonline.com/${tenantId}/v2.0`,
        subject: 'oid-1',
        name: 'Anna',
        email: null,
      });
      expect(memberId).not.toBe('boss');
      expect(await world.readTable('member')).toContainEqual(
        expect.objectContaining({ id: memberId, email: null, role: 'viewer' }),
      );
    } finally {
      await world.close();
    }
  });

  it('does not ask Microsoft for an address, and needs an oid', async () => {
    const issuer = await openIssuer(microsoftRule);
    const address = await createMethod(microsoftRule, issuer).start(createAttempt(microsoftRule));

    expect(new URL(address).searchParams.get('scope')).toBe('openid profile');
    await expect(
      signIn(microsoftRule, { claims: { ...microsoftClaims, oid: undefined } }),
    ).rejects.toMatchObject(notGenuine);
  });
});

describe('OpenIdConnectSignInMethod with any provider (F50, task 1756)', () => {
  it('keeps an address only when the provider says it is verified', async () => {
    const email = 'anna@example.com';
    const emails: Array<string | null> = [];
    for (const isVerified of [true, false, 'true', undefined]) {
      const claims = { email, email_verified: isVerified };
      emails.push((await signIn(createOtherRule(), { claims })).email);
    }

    expect(emails).toEqual([email, null, null, null]);
  });

  it('refuses the issuers that let anyone in, and one without https', () => {
    const issuerAddresses = [
      'https://accounts.google.com',
      'https://ACCOUNTS.google.com:443/',
      'https://accounts.google.com./',
      'https://login.microsoftonline.com/common/v2.0',
      'https://login.microsoftonline.com/organizations/v2.0',
      `https://login.microsoftonline.com/${personalAccountsTenantId}/v2.0`,
      'https://login.microsoftonline.us/common/v2.0',
      'https://login.live.com',
      'https://sts.windows.net/common/',
      'http://sign-in.example.com/realms/acme',
      'http://localhost.example.com',
    ];

    for (const issuer of issuerAddresses) {
      expect(() => createOtherRule(issuer), issuer).toThrow(expect.objectContaining(invalid));
    }
  });

  it('takes an issuer on this machine without https', async () => {
    await expect(signIn(createOtherRule('http://localhost:8080'))).resolves.toMatchObject({
      issuer: 'http://localhost:8080',
    });
  });

  it('believes no address of a Microsoft tenant here either', async () => {
    const rule = createOtherRule(`https://login.microsoftonline.us/${tenantId}/v2.0`);
    const claims = { email: 'boss@example.com', email_verified: true };

    expect((await signIn(rule, { claims })).email).toBeNull();
  });

  it('sends the secret in the header to a provider that wants it there', async () => {
    await expect(signIn(createOtherRule(), { isSecretInHeader: true })).resolves.toMatchObject({
      subject: 'subject-1',
    });
  });

  it('takes a name in one line and of a bounded length', async () => {
    const claims = { name: `An\nna${'a'.repeat(500)}` };
    const long = await signIn(createOtherRule(), { claims });
    const none = await signIn(createOtherRule());

    expect(long.name).toMatch(/^An naa+$/);
    expect(long.name).toHaveLength(100);
    expect(none.name).toBe('No name');
  });
});

describe('OpenIdConnectSignInMethod and an answer that is not genuine (F50, task 1756)', () => {
  const rule = createOtherRule();
  let issuer: FakeIssuer;
  let method: OpenIdConnectSignInMethod;
  let attempt: ISignInAttempt;

  beforeEach(async () => {
    issuer = await openIssuer(rule);
    method = createMethod(rule, issuer);
    attempt = createAttempt(rule);
  });

  it('refuses an issuer that answers as someone else', async () => {
    const stranger = 'https://evil.example';

    await expect(signIn(rule, { describedIssuer: stranger })).rejects.toMatchObject(invalid);
    await expect(signIn(rule, { claims: { iss: stranger } })).rejects.toMatchObject(notGenuine);
  });

  it('refuses a token with a wrong signature or none, or that is not for this sign-in', async () => {
    const pastSeconds = Math.floor(Date.now() / 1000) - 60;
    const faults: IFakeIssuerFaults[] = [
      { hasStrangeKey: true },
      { hasNoSignature: true },
      { hasNoIdToken: true },
      { claims: { aud: 'another-app' } },
      { claims: { aud: [testClient.id, 'another-app'], azp: 'another-app' } },
      { claims: { nonce: 'of another attempt' } },
      { claims: { nonce: undefined } },
      { claims: { exp: pastSeconds } },
      { claims: { sub: '' } },
      { claims: { sub: undefined } },
    ];

    for (const fault of faults) {
      await expect(signIn(rule, fault), JSON.stringify(fault)).rejects.toMatchObject(notGenuine);
    }
  });

  it('refuses the answer to another attempt, and one answer twice', async () => {
    const other = createAttempt(rule);
    const answer = issuer.authorize(await method.start(attempt));
    await expect(method.finish(other, answer)).rejects.toMatchObject(notGenuine);

    // With the state put right, the code itself is still tied to the other browser's PKCE verifier.
    const withOtherState = answer.replace(attempt.token, other.token);
    await expect(method.finish(other, withOtherState)).rejects.toMatchObject({
      ...notGenuine,
      detail: 'invalid_grant',
    });

    const good = issuer.authorize(await method.start(attempt));
    await expect(method.finish(attempt, good)).resolves.toMatchObject({ subject: 'subject-1' });
    await expect(method.finish(attempt, good)).rejects.toMatchObject(notGenuine);
  });

  it('builds the return address from adminUrl, not from Host', async () => {
    const address = await method.start(attempt);
    const { search } = new URL(issuer.authorize(address));

    expect(new URL(address).searchParams.get('redirect_uri')).toBe(attempt.returnAddress);
    // The issuer compares the address of the exchange with the one of the start, so a host from the request would fail.
    await expect(
      method.finish(attempt, `http://evil.example/anywhere${search}`),
    ).resolves.toMatchObject({ subject: 'subject-1' });
  });

  it('sends the browser off with PKCE, the state and the nonce, and with no secret', async () => {
    const { origin, pathname, searchParams } = new URL(await method.start(attempt));
    const { code_challenge: challenge, ...others } = Object.fromEntries(searchParams);

    expect(`${origin}${pathname}`).toBe(`${rule.issuer}/authorize`);
    expect(challenge).toMatch(/^[\w-]{43}$/);
    expect(challenge).not.toBe(attempt.codeVerifier);
    expect(others).toEqual({
      client_id: testClient.id,
      code_challenge_method: 'S256',
      nonce: attempt.nonce,
      redirect_uri: attempt.returnAddress,
      response_type: 'code',
      scope: 'openid email profile',
      state: attempt.token,
    });
  });

  it('tells a person who said no from a provider that failed', async () => {
    const answer = `${attempt.returnAddress}?state=${attempt.token}&error=`;

    await expect(method.finish(attempt, `${answer}access_denied`)).rejects.toMatchObject({
      refusal: 'cancelled',
      detail: 'access_denied',
    });
    await expect(method.finish(attempt, `${answer}server_error`)).rejects.toMatchObject({
      ...notGenuine,
      detail: 'server_error',
    });
    await expect(method.finish(attempt, `${answer}<b>made up</b>`)).rejects.toMatchObject({
      ...notGenuine,
      detail: null,
    });
  });

  it('says that the provider is down, and asks it nothing before somebody signs in', async () => {
    expect(issuer.calls).toEqual([]);

    issuer.faults = { isDown: true };
    await expect(method.start(attempt)).rejects.toMatchObject({ refusal: 'providerUnavailable' });

    issuer.faults = {};
    await expect(method.start(attempt)).resolves.toContain('/authorize?');
  });

  it('waits five seconds for a provider that says nothing', async () => {
    issuer.faults = { isSilent: true };
    const timeLimit = new AbortController();
    const createTimeLimit = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(timeLimit.signal);

    const refused = expect(method.start(attempt)).rejects.toMatchObject({
      refusal: 'providerUnavailable',
      detail: 'OAUTH_TIMEOUT',
    });
    await until(() => issuer.calls.length > 0);
    timeLimit.abort(new DOMException('The time is over.', 'TimeoutError'));
    await refused;
    expect(createTimeLimit.mock.calls).toEqual([[5_000]]);
  });

  it('says that the provider is down when it answers with a fault, or without end', async () => {
    const faults = [{ brokenStatus: 502 }, { brokenStatus: 200 }, { paddingLength: 256 * 1024 }];

    for (const fault of faults) {
      issuer.faults = fault;
      await expect(method.start(attempt), JSON.stringify(fault)).rejects.toMatchObject({
        refusal: 'providerUnavailable',
      });
    }
    issuer.faults = { paddingLength: 200 * 1024 };
    await expect(method.start(attempt)).resolves.toContain('/authorize?');
  });

  it('knows an app that is refused with a challenge', async () => {
    const outdated = createMethod(rule, issuer, 'old secret');
    const answer = issuer.authorize(await outdated.start(attempt));
    issuer.faults = { hasChallenge: true };

    await expect(outdated.finish(attempt, answer)).rejects.toMatchObject({
      ...notGenuine,
      detail: 'client_refused',
    });
  });

  it('names a wrong app secret by its code, and carries no token in the error', async () => {
    const outdated = createMethod(rule, issuer, 'old secret');
    const answer = issuer.authorize(await outdated.start(attempt));
    const error: unknown = await outdated
      .finish(attempt, answer)
      .catch((reason: unknown) => reason);

    expect(error).toMatchObject({ ...notGenuine, detail: 'invalid_client' });
    expect(error).not.toHaveProperty('cause');
  });
});
