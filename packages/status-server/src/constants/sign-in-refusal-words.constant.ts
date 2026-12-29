import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';
import type { ISignInRefusalWords } from '../interfaces/i-sign-in-refusal-words.js';

const failed = 'That did not work';
const closed = 'You cannot open this';

/** What a person is told when a sign-in did not work. Nothing here repeats what the provider or the browser sent. */
export const signInRefusalWords: Readonly<Record<SignInRefusal, ISignInRefusalWords>> = {
  [SignInRefusal.attemptOver]: {
    status: 400,
    title: failed,
    text: 'This sign-in is over. It works once, for ten minutes, in the browser it was started in. Start again.',
  },
  [SignInRefusal.cancelled]: {
    status: 403,
    title: failed,
    text: 'The sign-in was cancelled, or your provider did not allow it. Start again, or ask whoever runs your sign-in provider.',
  },
  [SignInRefusal.providerUnavailable]: {
    status: 500,
    title: failed,
    text: 'The sign-in provider does not answer. Try again in a minute, or use another way to sign in.',
  },
  [SignInRefusal.answerNotGenuine]: {
    status: 400,
    title: failed,
    text: 'The answer of the sign-in provider could not be trusted, so nobody was signed in. Start again.',
  },
  [SignInRefusal.notAllowed]: {
    status: 403,
    title: closed,
    text: 'This account may not sign in here. Use the account of your company, or ask an owner of this status page.',
  },
  [SignInRefusal.knownByAnotherMethod]: {
    status: 403,
    title: 'You already have an account',
    text: 'You have another way to sign in here. Sign in that way first. Then add this one under "Ways to sign in".',
  },
  [SignInRefusal.usedByAnotherMember]: {
    status: 403,
    title: failed,
    text: 'This sign-in belongs to somebody else here, so it was not added.',
  },
  [SignInRefusal.memberDisabled]: {
    status: 403,
    title: closed,
    text: 'Your account here is switched off. Ask an owner of this status page.',
  },
};
