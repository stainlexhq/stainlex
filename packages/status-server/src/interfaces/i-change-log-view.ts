import type { IChangedThing } from './i-changed-thing.js';
import type { IPersonZone } from './i-person-zone.js';
import type { ISignedInMember } from './i-signed-in-member.js';

/** What the change log draws from. */
export interface IChangeLogView {
  /** Who looks. */
  member: ISignedInMember;
  /** The zone in which the person reads times. */
  zone: IPersonZone;
  /** Now, in milliseconds since 1970. */
  nowMs: number;
  /** Everything the changes name, by its id. */
  things: ReadonlyMap<string, IChangedThing>;
}
