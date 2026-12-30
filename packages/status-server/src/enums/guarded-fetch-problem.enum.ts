/** Why an address that a person typed gave no answer (F50, design of the hub §H4.2). */
export enum GuardedFetchProblem {
  /** Not `https` on port 443 with the name of a host that has a dot, or it has a user in it. */
  addressNotAllowed = 'addressNotAllowed',
  /** The DNS knows no IP address of the name. */
  nameUnknown = 'nameUnknown',
  /** At least one IP address of the name is private or reserved. */
  addressNotPublic = 'addressNotPublic',
  /** More redirects than are followed. */
  tooManyRedirects = 'tooManyRedirects',
  /** The answer has more bytes than asked for. */
  answerTooLarge = 'answerTooLarge',
  /** The time was over before the whole answer was there. */
  timedOut = 'timedOut',
  /** No connection, a certificate for another name, or an answer that breaks off or cannot be unpacked. */
  noAnswer = 'noAnswer',
}
