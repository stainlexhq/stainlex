import type { SafeHtml } from '../services/safe-html.function.js';

/** The end of a form about an incident: what will happen, and the buttons. */
export interface IFormEnd {
  /** The switch that decides whether people are told; nothing when nobody can be. */
  tellSwitch?: SafeHtml | string;
  /** What will happen, in one sentence. */
  consequence: SafeHtml | string;
  /** What the button does. */
  buttonLabel: SafeHtml | string;
  /** What the button says when the person is asked whether a time was read right. */
  confirmLabel: string;
  /** The way out beside the button. */
  wayOut?: SafeHtml;
  /** Whether the button is only an outline, because the screen has more to do than this. */
  isSecondary?: boolean;
}
