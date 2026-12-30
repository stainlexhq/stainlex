import type { IComponent } from '@stainlex/status';

import type { IAdminPage } from './i-admin-page.js';
import type { IPersonZone } from './i-person-zone.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** What the screens of the incidents draw from: who looks, in which zone, and the page as it is now. */
export interface IIncidentScreenView {
  /** The page. Its revision was read before the rest, so that a change in between is noticed. */
  page: IAdminPage;
  /** Who looks. */
  member: ISignedInMember;
  /** The zone in which the person types and reads times. */
  zone: IPersonZone;
  /** Whether that person may change anything. */
  isEditor: boolean;
  /** The components in the page's order, those that have left it included: a past incident still names them. */
  components: readonly IComponent[];
  /** Now, in milliseconds since 1970. */
  nowMs: number;
}
