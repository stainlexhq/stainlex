import type { SafeHtml } from '../services/safe-html.function.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** An act that cannot be taken back, with its question (F50, look guide §8.3). */
export interface IConfirmForm {
  /** The address it posts to: the screen's own. */
  path: string;
  /** Who is asked. */
  member: ISignedInMember;
  /** What is sent with it, by name. */
  hiddenFields: ReadonlyMap<string, string>;
  /** What the closed line says. */
  summary: string;
  /** The question. */
  question: string;
  /** What will happen. */
  text: SafeHtml | string;
  /** What the person fills in first, such as a name to type; left out when a press is enough. */
  field?: SafeHtml;
  /** What the button does. */
  buttonLabel: string;
  /** Whether it needs a sign-in of the last hour, as deleting does (F50, design part 2 §9.3); left out, it does. */
  isRecentSignInNeeded?: boolean;
  /** Whether the question is open already, because it is what the screen is about now. */
  isOpen: boolean;
}
