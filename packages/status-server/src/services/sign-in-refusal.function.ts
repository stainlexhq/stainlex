import {
  AuthorizationResponseError,
  ClientError,
  ResponseBodyError,
  WWWAuthenticateChallengeError,
} from 'openid-client';

import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';

/** What the library says when the provider answered with something that no provider answers, or not at all. */
const unavailableCodes: ReadonlySet<string> = new Set([
  'OAUTH_TIMEOUT',
  'OAUTH_ABORT',
  'OAUTH_RESPONSE_IS_NOT_CONFORM',
  'OAUTH_RESPONSE_IS_NOT_JSON',
  'OAUTH_PARSE_ERROR',
]);

/** An error code of OAuth. The return address is open to anybody, so other text in its place is not repeated. */
const errorCodePattern = /^[a-z_]{1,40}$/;

/** @returns the provider's error code, if it is one. */
function readErrorCode(error: string): string | null {
  return errorCodePattern.test(error) ? error : null;
}

/** @returns the refusal for an error that is not an answer of the provider's own, such as a check that failed. */
function toLibraryRefusal(error: unknown): SignInRefusedException {
  const code = error instanceof ClientError ? (error.code ?? null) : null;
  // `fetch` rejects with a plain `TypeError` when there is no connection.
  const isUnavailable = code === null ? error instanceof TypeError : unavailableCodes.has(code);
  return new SignInRefusedException(
    isUnavailable ? SignInRefusal.providerUnavailable : SignInRefusal.answerNotGenuine,
    code,
  );
}

/**
 * Turns an error of `openid-client` into the refusal that a person is shown.
 *
 * @param error - what the library, or the call it made, threw.
 * @returns the refusal. It does not carry the error itself: that can hold the token, the code and the person's claims.
 */
export function toSignInRefusal(error: unknown): SignInRefusedException {
  if (error instanceof AuthorizationResponseError) {
    return error.error === 'access_denied'
      ? new SignInRefusedException(SignInRefusal.cancelled, error.error)
      : new SignInRefusedException(SignInRefusal.answerNotGenuine, readErrorCode(error.error));
  }
  if (error instanceof ResponseBodyError) {
    return new SignInRefusedException(SignInRefusal.answerNotGenuine, readErrorCode(error.error));
  }
  // A 401 with a challenge comes instead of an error code, mostly for an app secret that is wrong or has run out.
  if (error instanceof WWWAuthenticateChallengeError) {
    return new SignInRefusedException(SignInRefusal.answerNotGenuine, 'client_refused');
  }
  return toLibraryRefusal(error);
}
