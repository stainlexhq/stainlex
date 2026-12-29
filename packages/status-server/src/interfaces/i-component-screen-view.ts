import type { IComponent, IComponentGroup, IIncidentClaim } from '@stainlex/status';

import type { IAdminPage } from './i-admin-page.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** What the screens of the components draw from: who looks, and the components as they are now. */
export interface IComponentScreenView {
  /** The page. Its revision was read before the rest, so that a change in between is noticed. */
  page: IAdminPage;
  /** Who looks. */
  member: ISignedInMember;
  /** Whether that person may change anything. */
  isEditor: boolean;
  /** The components on the page, in its order. */
  components: readonly IComponent[];
  /** The components that have left it. */
  archivedComponents: readonly IComponent[];
  /** The groups, in the page's order. */
  groups: readonly IComponentGroup[];
  /** What open incidents and running downtime say about the components. */
  claims: readonly IIncidentClaim[];
}
