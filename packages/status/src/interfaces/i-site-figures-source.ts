import type { LinkedPageState } from '../enums/linked-page-state.enum.js';
import type { ISiteComponentRow } from './i-site-component-row.js';
import type { ISiteRows } from './i-site-rows.js';

/** What the figures of a page are worked out from (F50, design part 2 §8.4). */
export interface ISiteFiguresSource extends Pick<ISiteRows, 'spans' | 'importedDays'> {
  /** The components. */
  components: ReadonlyArray<Pick<ISiteComponentRow, 'id' | 'startDate' | 'archivedAtMs'>>;
  /** What the lines of the list of other status pages show; `null` for a link without a state. */
  linkedStates: ReadonlyArray<LinkedPageState | null>;
}
