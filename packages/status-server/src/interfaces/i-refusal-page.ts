import type { SafeHtml } from '../services/safe-html.function.js';
import type { IPageRow } from './i-page-row.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** Who a page that says no is for. */
export interface IRefusalReader {
  /** The person who is signed in; `null` for nobody. */
  member: ISignedInMember | null;
  /** The status page; `null` before the set-up. */
  page: IPageRow | null;
}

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
