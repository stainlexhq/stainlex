/** The two standard headers by which a mail program offers to leave with one click (RFC 8058). */
export interface ILeaveHeaders {
  /** Where to send the request, in angle brackets. */
  'List-Unsubscribe': string;
  /** What to send there. The words are the standard's. */
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click';
}
