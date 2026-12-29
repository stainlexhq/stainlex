import type { ComponentStatus, PageState } from '@stainlex/status';

/** One component in a preview of what readers will see. */
export interface IPreviewPart {
  /** Its name. */
  name: string;
  /** What the page will say of it. */
  status: ComponentStatus;
}

/** What readers will see of an incident (F50, look guide §6, `.preview`). */
export interface IIncidentPreview {
  /** The mark of its state. */
  mark: PageState;
  /** The word for its state. */
  stateLabel: string;
  /** Its title; empty while there is none. */
  name: string;
  /** When it started, in words. */
  started: string;
  /** Now, in the same words: when it starts if nobody types a time. Left out where nothing can be typed. */
  now?: string;
  /** The text of the update; empty while there is none. */
  message: string;
  /** The components it names, in the page's order. */
  parts: readonly IPreviewPart[];
}
