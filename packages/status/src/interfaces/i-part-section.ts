import type { ISiteComponent } from './i-site-component.js';
import type { ISiteGroup } from './i-site-group.js';

/** A group of parts on the page, or the parts between two groups. */
export interface IPartSection {
  /** The group; `null` for parts that stand in none. */
  group: ISiteGroup | null;
  /** The id of the group before it, or `start`. */
  before: string;
  /** Its parts, in the page's order. */
  components: ISiteComponent[];
}
