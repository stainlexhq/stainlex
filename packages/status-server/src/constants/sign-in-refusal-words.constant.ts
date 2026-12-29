import { SignInRefusal } from '../enums/sign-in-refusal.enum.js';

/** What a person is told when a sign-in did not work. Nothing here repeats what the provider or the browser sent. */
export const signInRefusalWords = {
  [SignInRefusal.attemptOver]:
    'This sign-in is over. It works once, for ten minutes, in the browser it was started in. Start again.',
  [SignInRefusal.cancelled]: 'The sign-in was cancelled. Start again when you are ready.',
  [SignInRefusal.providerUnavailable]:
    'The sign-in provider does not answer. Try again in a minute, or use another way to sign in.',
  [SignInRefusal.answerNotGenuine]:
    'The answer of the sign-in provider could not be trusted, so nobody was signed in. Start again.',
  [SignInRefusal.notAllowed]:
    'This account may not sign in here. Use the account of your company, or ask an owner of this status page.',
  [SignInRefusal.knownByAnotherMethod]:
    'You already have an account here with another way to sign in. Sign in that way, then add this one under “Ways to sign in”.',
  [SignInRefusal.usedByAnotherMember]:
    'This sign-in belongs to somebody else here, so it was not added.',
  [SignInRefusal.memberDisabled]:
    'Your account here is switched off. Ask an owner of this status page.',
} satisfies Record<SignInRefusal, string>;
