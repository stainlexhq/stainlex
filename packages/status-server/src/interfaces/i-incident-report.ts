import type { SafeHtml } from '../services/safe-html.function.js';
import type { IIncidentFormState } from './i-incident-form-state.js';

/** The form that puts an incident on the page: a new one, or a draft with another text (F50, design appendix §D). */
export interface IIncidentReport {
  /** The address it posts to: the screen's own. */
  path: string;
  /** The values, and what is said about them. */
  state: IIncidentFormState;
  /** What it does, for the screen of a draft, which has several forms. */
  action?: string;
  /** By which the browser keeps what is typed, as `renderDraftData` makes it; left out for a form that is not kept. */
  draft?: SafeHtml;
  /** The way out beside the button. */
  wayOut?: SafeHtml;
}
