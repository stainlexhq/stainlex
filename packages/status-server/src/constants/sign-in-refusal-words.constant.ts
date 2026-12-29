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
  [SignInRefusal.membershipHidden]: {
    status: 403,
    title: failed,
    text: 'GitHub was not allowed to tell us which organisations you are in, so nobody was signed in. Start again, and allow access to your organisations and teams.',
  },
  [SignInRefusal.emailHidden]: {
    status: 403,
    title: failed,
    text: 'GitHub was not allowed to tell us your email address, so nobody was signed in. Start again, and allow access to your email addresses.',
  },
  // UNCONFIRMED until it is tried by hand (task 1757): that GitHub answers 404 for an OAuth app the organisation has not
  // allowed. It documents a 403 for GitHub Apps only. How an owner allows one, read on 2026-12-29:
  // https://docs.github.com/en/organizations/managing-oauth-access-to-your-organizations-data/approving-oauth-apps-for-your-organization
  [SignInRefusal.membershipNotShown]: {
    status: 403,
    title: closed,
    text: 'GitHub does not show you as a member. Either you are not in the organisation or the team that may sign in here, or it has not allowed this app. An owner of the organisation can add you, or allow the app on GitHub: Settings, Third-party Access, OAuth app policy, then Review and Grant access.',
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
