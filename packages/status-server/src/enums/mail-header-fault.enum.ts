/** What is wrong with the headers of the test email that somebody pasted (F50, design part 2 §10.2). */
export enum MailHeaderFault {
  /** It is no email. */
  notHeaders = 'notHeaders',
  /** It is another email than the last test. */
  otherEmail = 'otherEmail',
  /** The two headers by which one leaves did not arrive as they were sent. */
  leaveHeadersChanged = 'leaveHeadersChanged',
  /** It has no DKIM signature. */
  notSigned = 'notSigned',
  /** The mailbox does not say whether a signature is right, or which one of several is. */
  noVerdict = 'noVerdict',
  /** The mailbox found no signature right. */
  signatureInvalid = 'signatureInvalid',
  /** The signature is right, and leaves out a header by which one leaves. */
  leaveHeadersNotSigned = 'leaveHeadersNotSigned',
}
