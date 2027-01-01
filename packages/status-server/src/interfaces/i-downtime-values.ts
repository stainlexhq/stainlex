import type { ITypedDowntimeWindow } from '@stainlex/status';

/**
 * Everything the form of a downtime holds (F50, design appendix §D, screens 4 and 5). Each value is a text, so that what a
 * person changed is what differs from the text the field held at first.
 */
export interface IDowntimeValues extends ITypedDowntimeWindow {
  /** The title. */
  name: string;
  /** The ids of its components in the page's order, with a space between them. */
  parts: string;
  /** The text for readers; empty for the usual one. */
  message: string;
  /** `on` when it starts by itself; empty when a person starts it. */
  isStarting: string;
  /** `on` when it ends by itself; empty when a person finishes it. */
  isEnding: string;
  /** `on` when its components go back to working at the end; empty when not. */
  isReleasing: string;
  /** `on` when subscribers are told of it now, or of a new message; empty when not. */
  isTelling: string;
  /** `on` when they are reminded one hour before; empty when not. */
  isReminding: string;
  /** `on` when they are told of the start; empty when not. */
  isTellingStart: string;
  /** `on` when they are told of the end; empty when not. */
  isTellingEnd: string;
}
