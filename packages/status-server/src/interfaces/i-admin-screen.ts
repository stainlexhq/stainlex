import type { SafeHtml } from '../services/safe-html.function.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** One screen of the admin, as the shell frames it (F50, look guide §4). */
export interface IAdminScreen {
  /** The heading, also in the browser's tab. */
  title: string;
  /** The name of the status page. */
  pageName: string;
  /** Where readers go; `null` when `status.yml` does not say. */
  publicUrl: string | null;
  /** The path of the menu's line to mark as the current one. */
  menuPath: string;
  /** Who looks at it. */
  member: ISignedInMember;
  /** The buttons beside the heading; `null` for none. */
  actions: SafeHtml | null;
  /** Everything under the heading. */
  content: SafeHtml;
}
