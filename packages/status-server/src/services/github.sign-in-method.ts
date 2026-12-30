import type { IGithubSignInConfig } from '@stainlex/status';
import * as openid from 'openid-client';

import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInMethodInvalidException } from '../exceptions/sign-in-method-invalid.exception.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';
import type { IGithubEmail } from '../interfaces/i-github-email.js';
import type { IGithubMembership } from '../interfaces/i-github-membership.js';
import type { IGithubUser } from '../interfaces/i-github-user.js';
import type { ISignInAttempt } from '../interfaces/i-sign-in-attempt.js';
import type { ISignInIdentity } from '../interfaces/i-sign-in-identity.js';
import type { IProviderSignInMethod } from '../ports/provider-sign-in-method.port.js';
import { readDisplayName, readVerifiedEmail } from './id-token-claims.function.js';
import { limitAnswerSize } from './limit-answer-size.function.js';
import { toSignInRefusal } from './sign-in-refusal.function.js';

/**
 * How long one call to GitHub may take. The calls of a sign-in go out in two rounds, or three with a team, so it takes 15
 * seconds at most. A request of ours has 20.
 */
const callTimeoutSeconds = 5;

/** GitHub's addresses for signing in. GitHub names this issuer in its answers, and the library compares it. */
const signInServer = {
  issuer: 'https://github.com/login/oauth',
  authorization_endpoint: 'https://github.com/login/oauth/authorize',
  token_endpoint: 'https://github.com/login/oauth/access_token',
} as const;

const apiAddress = 'https://api.github.com';

/** GitHub refuses a call that does not say who makes it. The version is the newest, so the one that is kept longest. */
const apiHeaders = {
  Accept: 'application/vnd.github+json',
  'User-Agent': 'stainlex-status',
  'X-GitHub-Api-Version': '2026-03-10',
} as const;

/** The smallest scopes that show a private membership and which address is verified. Neither allows any writing. */
const scopes = 'read:org user:email';

/** The scope of the membership, or one that includes it, in the list that GitHub gives with a token. */
const membershipScopePattern = /(?:^|[\s,])(?:read|write|admin):org(?:$|[\s,])/;

/** The scope of the email addresses, or `user`, which includes it. GitHub then names only `user`. */
const emailScopePattern = /(?:^|[\s,])user(?::email)?(?:$|[\s,])/;

/** The name of an organisation in its address, such as `acme`. */
const organisationPattern = /^[a-z\d](?:[a-z\d-]*[a-z\d])?$/i;

/** The name of a team in its address, such as `on-call`. */
const teamPattern = /^[\w-][\w.-]*$/;

/** What an answer of the token address holds, as far as it is read here. */
type RefusedExchange = Partial<openid.TokenEndpointResponse> | null;

/**
 * Gives a refused exchange the status of the standard, 400: GitHub documents errors in the body and no status for them.
 * Only so does the library read the error code, which tells the host that the app's secret is wrong.
 */
function markRefusedExchange(fetchFromGithub: openid.CustomFetch): openid.CustomFetch {
  return async (address, options) => {
    const answer = await fetchFromGithub(address, options);
    if (address !== signInServer.token_endpoint || answer.status !== 200) {
      return answer;
    }
    const text = await answer.text();
    return new Response(text, {
      status: isError(text) ? 400 : 200,
      headers: answer.headers,
    });
  };
}

/** Whether a JSON text is an error of OAuth. What is no JSON is left to the library. */
function isError(text: string): boolean {
  try {
    return typeof (JSON.parse(text) as RefusedExchange)?.error === 'string';
  } catch {
    return false;
  }
}

/** @returns the fields of an answer, none of them sure to be there. */
async function readFields<T>(answer: Response): Promise<Partial<T>> {
  try {
    return ((await answer.json()) as Partial<T> | null) ?? {};
  } catch {
    throw new SignInRefusedException(SignInRefusal.answerNotGenuine, 'answer_is_not_json');
  }
}

/** Whether GitHub answers no because it was asked too often: by a header, or for its second limit only in words. */
async function isRateLimited(answer: Response): Promise<boolean> {
  return (
    answer.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(await answer.text())
  );
}

/**
 * Lets in the active members of one GitHub organisation, or of one team in it (F50, design part 2 §9.2).
 *
 * @remarks
 * GitHub signs people in with OAuth and gives no signed token about them, so this asks its API who came back, which
 * address is theirs and whether they are a member. The code flow, the state and PKCE are `openid-client`'s work, as for the
 * other providers. The token is used for these questions and then forgotten.
 *
 * A person is known by the number that GitHub gives them. The login is only used to ask for the team, right after GitHub
 * told it. The email address is their primary one, if GitHub has verified it; the one of the profile is not read, as the
 * documentation does not say that it is verified.
 *
 * The questions that do not need each other are asked at once. With 5 seconds for a call, a sign-in takes 10 seconds at
 * most, or 15 with a team.
 *
 * Sources, read on 2026-12-29:
 * https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps,
 * https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/scopes-for-oauth-apps,
 * https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api.
 */
export class GithubSignInMethod implements IProviderSignInMethod {
  readonly name = 'github';

  readonly issuer = signInServer.issuer;

  private readonly github: openid.Configuration;

  private readonly organisation: string;

  private readonly team: string | undefined;

  /**
   * @param config - `signIn.github` of `status.yml`.
   * @param fetchFromGithub - makes the calls to GitHub: the platform's `fetch`, or a test's.
   * @throws {SignInMethodInvalidException} when the organisation or the team is not a name as GitHub has them in addresses.
   */
  constructor(
    { organisation, team, clientId, clientSecret }: IGithubSignInConfig,
    fetchFromGithub: openid.CustomFetch,
  ) {
    if (!organisationPattern.test(organisation)) {
      throw new SignInMethodInvalidException(
        'signIn.github.organisation',
        'is not the name of an organisation. Write it as in its address: acme for https://github.com/acme.',
      );
    }
    if (team !== undefined && !teamPattern.test(team)) {
      throw new SignInMethodInvalidException(
        'signIn.github.team',
        'is not the name of a team as GitHub writes it in addresses. Write on-call for the team “On call”.',
      );
    }
    this.organisation = organisation;
    this.team = team;
    this.github = new openid.Configuration(
      signInServer,
      clientId,
      undefined,
      openid.ClientSecretPost(clientSecret),
    );
    this.github[openid.customFetch] = markRefusedExchange(limitAnswerSize(fetchFromGithub));
    this.github.timeout = callTimeoutSeconds;
  }

  /** @inheritdoc */
  async start(attempt: ISignInAttempt): Promise<string> {
    return openid.buildAuthorizationUrl(this.github, {
      scope: scopes,
      redirect_uri: attempt.returnAddress,
      state: attempt.token,
      code_challenge: await openid.calculatePKCECodeChallenge(attempt.codeVerifier),
      code_challenge_method: 'S256',
    }).href;
  }

  /** @inheritdoc */
  async finish(attempt: ISignInAttempt, answerAddress: string): Promise<ISignInIdentity> {
    const accessToken = await this.exchangeCode(attempt, answerAddress);
    const { organisation, team } = this;
    const [{ id, login, name }, email] = await Promise.all([
      this.readUser(accessToken),
      this.readPrimaryEmail(accessToken),
      team === undefined
        ? this.assertActiveMember(accessToken, `/user/memberships/orgs/${organisation}`)
        : null,
    ]);
    if (team !== undefined) {
      const teamPath = `/orgs/${organisation}/teams/${team}`;
      await this.assertActiveMember(
        accessToken,
        `${teamPath}/memberships/${encodeURIComponent(login)}`,
      );
    }
    return {
      issuer: this.issuer,
      subject: String(id),
      name: readDisplayName({ name: name ?? login }),
      email,
    };
  }

  /** @returns the token that GitHub gives for the code of an answer. */
  private async exchangeCode(attempt: ISignInAttempt, answerAddress: string): Promise<string> {
    // Only the query is GitHub's: behind a proxy the address of the request is not the public one.
    const answer = new URL(attempt.returnAddress);
    answer.search = new URL(answerAddress).search;
    let tokens: openid.TokenEndpointResponse;
    try {
      tokens = await openid.authorizationCodeGrant(this.github, answer, {
        expectedState: attempt.token,
        pkceCodeVerifier: attempt.codeVerifier,
      });
    } catch (error) {
      throw toSignInRefusal(error);
    }
    // A person can take a scope away. GitHub would then answer as if it blocked the app, or were down.
    const { scope = '' } = tokens;
    if (!membershipScopePattern.test(scope)) {
      throw new SignInRefusedException(SignInRefusal.membershipHidden, 'missing_read_org');
    }
    if (!emailScopePattern.test(scope)) {
      throw new SignInRefusedException(SignInRefusal.emailHidden, 'missing_user_email');
    }
    return tokens.access_token;
  }

  /** @returns the person whom the token stands for. */
  private async readUser(accessToken: string): Promise<IGithubUser> {
    const answer = await this.callApi(accessToken, '/user');
    if (answer.status !== 200) {
      throw this.toUnexpectedAnswer(answer);
    }
    const { id, login, name = null } = await readFields<IGithubUser>(answer);
    // Two people must never share an id, as they would with one that is missing or was rounded.
    if (id === undefined || !Number.isSafeInteger(id) || id <= 0 || typeof login !== 'string') {
      throw new SignInRefusedException(SignInRefusal.answerNotGenuine, 'missing_id');
    }
    return { id, login, name };
  }

  /**
   * Reads the address by which an owner may have added the person.
   *
   * @returns the primary address, if GitHub has verified it; `null` otherwise.
   * @throws {SignInRefusedException} `providerUnavailable` when the addresses cannot be read. Trying again costs a click,
   *   but without the address an added person would become a second one, and stay so.
   */
  private async readPrimaryEmail(accessToken: string): Promise<string | null> {
    const answer = await this.callApi(accessToken, '/user/emails?per_page=100');
    if (answer.status !== 200) {
      throw this.toUnexpectedAnswer(answer);
    }
    const emails: unknown = await answer.json().catch(() => null);
    if (!Array.isArray(emails)) {
      throw new SignInRefusedException(SignInRefusal.providerUnavailable, 'emails_are_not_a_list');
    }
    const primary = (emails as Array<Partial<IGithubEmail> | null>).find(
      (email) => email?.primary === true,
    );
    return readVerifiedEmail({ email: primary?.email, email_verified: primary?.verified });
  }

  /** Refuses everybody but an active member, by the one membership that counts. */
  private async assertActiveMember(accessToken: string, path: string): Promise<void> {
    const answer = await this.callApi(accessToken, path);
    if (answer.status === 404) {
      throw new SignInRefusedException(SignInRefusal.membershipNotShown);
    }
    if (answer.status === 403 && !(await isRateLimited(answer))) {
      throw new SignInMethodInvalidException(
        'signIn.github.organisation',
        'does not let this app see its members. The organisation itself must own the app: make it in the settings of the organisation, not of a person, and write its id and secret in status.yml.',
      );
    }
    if (answer.status !== 200) {
      throw this.toUnexpectedAnswer(answer);
    }
    const { state, role } = await readFields<IGithubMembership>(answer);
    if (state !== 'active' || role === 'billing_manager') {
      throw new SignInRefusedException(SignInRefusal.notAllowed);
    }
  }

  /** Asks GitHub's API one question. */
  private async callApi(accessToken: string, path: string): Promise<Response> {
    try {
      return await openid.fetchProtectedResource(
        this.github,
        accessToken,
        new URL(`${apiAddress}${path}`),
        'GET',
        undefined,
        new Headers(apiHeaders),
      );
    } catch (error) {
      throw toSignInRefusal(error);
    }
  }

  /** @returns the refusal for a status that says nothing about the person. */
  private toUnexpectedAnswer({ status }: Response): SignInRefusedException {
    return new SignInRefusedException(SignInRefusal.providerUnavailable, `http_${String(status)}`);
  }
}
