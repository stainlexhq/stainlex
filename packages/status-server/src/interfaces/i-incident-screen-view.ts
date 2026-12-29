import type { IComponent } from '@stainlex/status';

import type { IAdminPage } from './i-admin-page.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** What the screens of the incidents draw from: who looks, and the page as it is now. */
export interface IIncidentScreenView {
  /** The page. Its revision was read before the rest, so that a change in between is noticed. */
  page: IAdminPage;
  /** Who looks. */
  member: ISignedInMember;
  /** Whether that person may change anything. */
  isEditor: boolean;
  /** The components in the page's order, those that have left it included: a past incident still names them. */
  components: readonly IComponent[];
  /** Now, in milliseconds since 1970. */
  nowMs: number;
}
