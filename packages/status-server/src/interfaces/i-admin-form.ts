import type { SafeHtml } from '../services/safe-html.function.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** A form of a screen, in a panel (F50, look guide §6). */
export interface IAdminForm {
  /** The address it posts to: the screen's own. */
  path: string;
  /** Who fills it in; the form carries the token of their session. */
  member: ISignedInMember;
  /** The heading of its panel; left out when the screen's own says enough. */
  title?: string;
  /** What else is sent with it, by name: the fields of `ChangeFormService`, and which of the screen's forms it is. */
  hiddenFields?: ReadonlyMap<string, string>;
  /** Its parts, each with one or more fields. */
  sections: readonly SafeHtml[];
  /** What will happen, in one sentence beside the button; empty for none. */
  consequence: string;
  /** What the button does, such as "Schedule downtime". */
  buttonLabel: string;
  /** Whether another form of the screen matters more, so that this one's button is only an outline. */
  isSecondary?: boolean;
  /** What stands beside the button: the way out, where the form is a question, or another button. */
  wayOut?: SafeHtml;
  /** Whether it has fields for files. */
  hasFiles?: boolean;
  /** Whether its answer is a file to save, so that the screen stays and its button must not go on looking busy. */
  isDownload?: boolean;
}
