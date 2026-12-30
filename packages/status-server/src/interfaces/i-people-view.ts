import type { IAdminPage } from './i-admin-page.js';
import type { IApiKey } from './i-api-key.js';
import type { IListedMember } from './i-listed-member.js';
import type { IPersonZone } from './i-person-zone.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** What the screen "People and keys" shows, read once for each request (F50, design appendix §D, screen 7). */
export interface IPeopleView {
  /** The status page. */
  page: IAdminPage;
  /** The owner who looks at it. */
  member: ISignedInMember;
  /** The zone in which the person reads days. */
  zone: IPersonZone;
  /** The people of the team, in the order of the list. */
  members: readonly IListedMember[];
  /** The API keys, the newest first. */
  keys: readonly IApiKey[];
  /** Now, in milliseconds since 1970. */
  nowMs: number;
}
