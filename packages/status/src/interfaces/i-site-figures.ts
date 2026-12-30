import type { OverallStatus } from '../enums/overall-status.enum.js';
import type { ISiteComponentFigures } from './i-site-component-figures.js';

/**
 * What the public model holds that is worked out and not copied (F50, design part 1 §4.3, part 2 §8.4).
 *
 * @remarks
 * Work it out from the same `ISiteRows` the mapper gets, never from a second read, which may be of another revision.
 */
export interface ISiteFigures {
  /** The status of the page as a whole. */
  overallStatus: OverallStatus;
  /** The figures by component id, for every component that is on the page. */
  components: ReadonlyMap<string, ISiteComponentFigures>;
}
