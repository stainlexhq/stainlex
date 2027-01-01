import type { SafeHtml } from '../services/safe-html.function.js';

/** What the form that corrects an update says of telling people of it late. */
export interface ILateTelling {
  /** The switch; empty when nobody can be told any more. */
  readonly tellSwitch: SafeHtml | string;
  /** Who will be told, or why nobody can be. */
  readonly sentence: SafeHtml | string;
}
