/** What every subscriber is promised, on the form and in the text they agree to. */
const promise =
  'We write about incidents and planned maintenance only. Every email has a link to leave.';

/** The words of the sign-up for status updates on the public page (F50, look guide §6), a part of `pageWords`. */
export const signUpWords = {
  address: 'Email address',
  subscribe: 'Subscribe',
  /** Beside the field for programs, for whoever sees the page without its style. */
  trap: 'Leave this empty',
  scope: 'Tell me about',
  wholePage: 'The whole page',
  someComponents: 'Only these components',
  promise,
  sentTitle: 'Check your email.',
  sent: 'Open the link we sent to confirm your address. If no email comes, try again in ten minutes.',
  refusedTitle: 'That did not work.',
  refused: 'Check the address, and choose the whole page or at least one component.',
  tooManyTitle: 'Too many sign-ups for now.',
  tooMany: 'Try again in an hour. The RSS and Atom feeds work meanwhile.',
  tooManyTodayTitle: 'No more sign-ups today.',
  tooManyToday: 'Sign-up is open again tomorrow. The RSS and Atom feeds work meanwhile.',
  unreachableTitle: 'Sign-up for status updates does not work right now.',
  unreachable: 'Try again later. The RSS and Atom feeds work meanwhile.',
  /** For a browser without a script, which cannot tell by itself that the server is down. */
  withoutScript:
    'If the next page does not open, sign-up for status updates does not work right now. The RSS and Atom feeds do.',
  /** Tells two components of one name apart. */
  componentOfGroup: (name: string, group: string): string => `${name} (${group})`,
  /**
   * What a person agrees to by the button of the confirm page. It is kept with their subscription word for word.
   *
   * @param pageName - the name of the page.
   * @param components - the names of the components they chose; `null` for the whole page.
   */
  consent: (pageName: string, components: readonly string[] | null): string =>
    `${pageName} may send you status updates about ${components === null ? 'the whole page' : `these components: ${components.join(', ')}`}. ${promise}`,
};
