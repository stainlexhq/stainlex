import type { SafeHtml } from '../services/safe-html.function.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** A form of a screen, in a panel (F50, look guide §6). */
export interface IAdminForm {
  /** The address it posts to: the screen's own. */
  path: string;
  /** Who fills it in; the form carries the token of their session. */
  member: ISignedInMember;
  /** Its parts, each with one or more fields. */
  sections: readonly SafeHtml[];
  /** What will happen, in one sentence beside the button; empty for none. */
  consequence: string;
  /** What the button does, such as "Schedule downtime". */
  buttonLabel: string;
}
