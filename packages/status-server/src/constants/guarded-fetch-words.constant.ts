import { GuardedFetchProblem } from '../enums/guarded-fetch-problem.enum.js';

/** What went wrong with an address that a person typed. The address is never quoted: it may hold a password. */
export const guardedFetchProblemWords: Readonly<Record<GuardedFetchProblem, string>> = {
  [GuardedFetchProblem.addressNotAllowed]:
    'Only addresses that begin with https:// and the name of a host can be read, without a port or a user name.',
  [GuardedFetchProblem.nameUnknown]: 'There is no host of this name.',
  [GuardedFetchProblem.addressNotPublic]:
    'This name leads into a private or reserved network, which is never read.',
  [GuardedFetchProblem.tooManyRedirects]: 'The address leads on to others too many times.',
  [GuardedFetchProblem.answerTooLarge]: 'The answer is too large.',
  [GuardedFetchProblem.timedOut]: 'The address did not answer in time.',
  [GuardedFetchProblem.noAnswer]: 'The address gave no answer that can be read.',
};
