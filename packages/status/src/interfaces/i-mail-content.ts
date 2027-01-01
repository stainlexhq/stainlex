import type { MailTone } from '../enums/mail-tone.enum.js';
import type { IMailFact } from './i-mail-fact.js';
import type { IMailLink } from './i-mail-link.js';
import type { IMailUpdate } from './i-mail-update.js';

/**
 * Everything a mail says, before it is drawn as HTML or as text (F50, task 1792). Both renderers read this and nothing else, so
 * that the two versions cannot say different things.
 */
export interface IMailContent {
  /** The subject line, on one line. */
  subject: string;
  /** What a mail list shows beside the subject. */
  preheader: string;
  /** The page's name. */
  pageName: string;
  /** Where the page is. */
  pageUrl: string;
  /** The address of the page's logo; `null` without one. */
  logoUrl: string | null;
  /** The team's own colour, `#rrggbb`, for the links and the button; `null` for ours. */
  accentColour: string | null;
  /** The mark's colour. */
  tone: MailTone;
  /** The state word beside the mark, such as `Investigating`. */
  stateWord: string;
  /** The heading: an event's name, or what a link mail is for. */
  title: string;
  /** A sentence before the rest; `null` for none. */
  lead: string | null;
  /** Facts under the title. */
  facts: readonly IMailFact[];
  /** The update to tell; `null` in a mail without one. */
  newest: IMailUpdate | null;
  /** The updates before it, newest first. */
  earlier: readonly IMailUpdate[];
  /** The one button. */
  action: IMailLink;
  /** A sentence after the button; `null` for none. */
  afterAction: string | null;
  /** Why the person gets this; `null` where the lead says it already. */
  reason: string | null;
  /** The links at the end: to change what they get and to leave. Empty in a mail to somebody who is not signed up. */
  footerLinks: readonly IMailLink[];
  /** Whose time the times are; `null` where no time is shown. */
  timeNote: string | null;
}
