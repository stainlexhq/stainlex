import type { IDToken, JsonValue } from 'openid-client';

import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import { SignInRefusedException } from '../exceptions/sign-in-refused.exception.js';

/** One mailbox, as `status.yml` takes one. */
const mailboxPattern = /^[^\s@]+@[^\s@]+$/;

/** The longest name that is kept. A provider lets people write their own. */
const maxNameLength = 100;

/** The name of a person whose provider gives none. */
const unknownName = 'No name';

/**
 * Reads the claim by which a provider knows a person.
 *
 * @param claims - the claims of a checked ID token.
 * @param name - the claim, such as `sub`.
 * @returns the provider's id of the person.
 * @throws {SignInRefusedException} `answerNotGenuine` without one: an empty id would be shared by everybody.
 */
export function requireSubject(claims: IDToken, name: string): string {
  const subject = claims[name];
  if (typeof subject !== 'string' || subject.trim() === '') {
    throw new SignInRefusedException(SignInRefusal.answerNotGenuine, `missing_${name}`);
  }
  return subject;
}

/**
 * Reads the name to show for a person.
 *
 * @param claims - the claims of a checked ID token, or the name alone from a provider without one.
 * @returns the name in one line of a bounded length. It is the person's own text: escape it like any other.
 */
export function readDisplayName(claims: Readonly<Record<string, JsonValue | undefined>>): string {
  const givenName = typeof claims.name === 'string' ? claims.name : '';
  const name = givenName
    .replaceAll(/\p{Cc}+/gu, ' ')
    .trim()
    .slice(0, maxNameLength);
  return name === '' ? unknownName : name;
}

/**
 * Reads the email address, if the provider vouches for it.
 *
 * @param claims - the claims of a checked ID token, or these two alone from a provider without one.
 * @returns the address; `null` unless `email_verified` is exactly `true`.
 */
export function readVerifiedEmail(
  claims: Readonly<Record<string, JsonValue | undefined>>,
): string | null {
  const { email, email_verified: isVerified } = claims;
  return isVerified === true && typeof email === 'string' && mailboxPattern.test(email)
    ? email
    : null;
}
