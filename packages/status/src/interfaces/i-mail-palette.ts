import type { MailTone } from '../enums/mail-tone.enum.js';

/** The colours of a mail in one theme (F50, task 1792): the values of the page's tokens in look guide §3 that a mail needs. */
export interface IMailPalette {
  /** `--status-surface`: behind the card. */
  surface: string;
  /** `--status-panel`: the card. */
  panel: string;
  /** `--status-inset`: a code span or block. */
  inset: string;
  /** `--status-line`: hairlines. */
  line: string;
  /** `--status-line-strong`: the edge of a quotation. */
  lineStrong: string;
  /** `--status-text`. */
  text: string;
  /** `--status-text-soft`. */
  soft: string;
  /** `--status-text-muted`. */
  muted: string;
  /** `--status-accent`: links. */
  accent: string;
  /** `--status-button`. */
  button: string;
  /** The edge of the button, in a mail of a team with a colour of its own. Our own button has none. */
  buttonLine?: string;
  /** `--status-on-button`. */
  onButton: string;
  /** The mark of each tone, which are `--status-ok`, `-degraded`, `-partial`, `-major`, `-maintenance` and `-bar-none`. */
  tones: Readonly<Record<MailTone, string>>;
}
