import type { SafeHtml } from '../services/safe-html.function.js';

/** A page that says no, before it has its frame. */
export interface IRefusalPage {
  /** The heading. */
  title: string;
  /** What happened, and what to do. */
  text: string;
  /** What stands between the text and the ways on; empty for nothing. */
  detail: SafeHtml | string;
  /** The ways on: links and forms with a button, the best one first. */
  actions: readonly SafeHtml[];
}
