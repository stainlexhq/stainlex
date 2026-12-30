import type { IRefusalWords } from '../interfaces/i-refusal-words.js';

/** What the admin says when it does not do what was asked, by HTTP status. Nothing here tells how it works inside. */
export const refusalWords = {
  400: {
    title: 'That did not work',
    text: 'The request could not be read. Go back and try again.',
  },
  401: {
    title: 'Sign in first',
    text: 'This needs somebody who is signed in.',
    isSignInNext: true,
    heldForm: 'signedOut',
  },
  403: { title: 'You cannot open this', text: 'Ask an owner of this status page if you need it.' },
  404: { title: 'There is nothing here', text: 'Check the address, or start again from Home.' },
  405: { title: 'That did not work', text: 'This address does not take that kind of request.' },
  408: { title: 'That took too long', text: 'The request did not arrive in time. Try again.' },
  413: { title: 'That is too large', text: 'Send less at once, and try again.' },
  422: {
    title: 'That did not work',
    text: 'Something in it does not fit. Look again, then try once more.',
  },
  429: { title: 'Too many requests', text: 'Wait a little, then try again.' },
  500: { title: 'Something went wrong here', text: 'It is not your fault. Try again in a minute.' },
} satisfies Record<number, IRefusalWords>;

/**
 * Said instead of the words for 403 when a request does not come from an open page of ours. The honest case is a page left
 * open over a new sign-in, so it says what helps then.
 */
export const forgedRequestWords: IRefusalWords = {
  title: 'That did not work',
  text: 'This did not come from an open page of this admin. Open the page again, then try once more.',
};

/** Said when a form comes from our own page but not from the session that sends it, as after a new sign-in. */
export const otherSessionWords: IRefusalWords = { ...forgedRequestWords, heldForm: 'signedInAnew' };

/** Said instead of the words for 401 when somebody is signed in, but has been for more than an hour. */
export const recentSignInWords: IRefusalWords = {
  title: 'Sign in again first',
  text: 'This change needs a sign-in from the last hour. Sign in again, then repeat it.',
  isSignInNext: true,
  heldForm: 'signInTooOld',
};

/** Said for a form with images whose session is over. The page can keep texts, but no files. */
export const signedOutUploadWords: IRefusalWords = {
  title: 'Sign in first',
  text: 'You are signed out by now, and images cannot be kept. Nothing was changed. Sign in, then choose them again.',
  isSignInNext: true,
};

/** Makes a sign-in link, in the container that the design's compose file names `status` (F50, design part 2 §9.5). */
const signInLinkCommand =
  'docker compose exec status stainlex status sign-in-link --email <your address>';

/** The only answer of the admin until it has an owner (F50, design part 2 §9.5). */
export const noOwnerWords: IRefusalWords = {
  title: 'Nobody can sign in yet',
  text: 'Someone who can open a terminal on the server can make you a link:',
  command: signInLinkCommand,
  isWithoutSignIn: true,
};

/** Said for a sign-in link that is used, too old or was never made. Which one it is, the page does not say. */
export const deadSignInLinkWords: IRefusalWords = {
  title: 'This link does not work any more',
  text: 'A link works once, for 15 minutes, and one from a mail only in the browser that asked for it. Someone who can open a terminal on the server can make you a new one:',
  command: signInLinkCommand,
  isSignInNext: true,
};

/** Said on every screen but Home while there is no status page; Home leads an owner to the set-up. */
export const notSetUpWords: IRefusalWords = {
  title: 'This status page is not set up yet',
  text: 'An owner gives it a name and its components first.',
  next: { path: '/', label: 'Go on' },
};

/** Said on the set-up screen once there is a status page, also to the second of two owners who set it up at once. */
export const alreadySetUpWords: IRefusalWords = {
  title: 'This status page is set up already',
  text: 'Nothing was changed. You can look at its components, and change them there.',
  next: { path: '/components', label: 'Open the components' },
};

/** What still works while a restored page waits for an owner, so that an outage waits for nobody. */
const restoredWay = {
  text: 'In an outage you can still write to the page, with the key of its store:',
  command: 'stainlex status <command> --without-admin',
};

/** Said to everybody but an owner who signs in to a restored page before an owner has confirmed it (F50, design part 3 §16.2). */
export const restoredSignInWords: IRefusalWords = {
  title: 'An owner has to look first',
  text: `This status page was restored from a backup, which may have brought back people who were removed. Only an owner can sign in until one has confirmed it on Home. ${restoredWay.text}`,
  command: restoredWay.command,
};

/** The same for an API key. */
export const restoredKeyWords: IRefusalWords = {
  title: restoredSignInWords.title,
  text: `This status page was restored from a backup, which may have brought back keys that were ended. No API key works until an owner has confirmed it on Home. ${restoredWay.text}`,
  command: restoredWay.command,
};

/** The HTTP statuses the admin refuses with. */
export type RefusalStatus = keyof typeof refusalWords;
