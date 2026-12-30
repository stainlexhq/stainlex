import type { ILinkedPageShown } from './i-linked-page-shown.js';
import type { ISiteDays } from './i-site-days.js';
import type { ISiteEdition } from './i-site-edition.js';
import type { ISiteFigures } from './i-site-figures.js';
import type { ISiteRows } from './i-site-rows.js';

/** All that a public model is made from (F50, design part 1 §5.3). */
export interface ISiteModelSource {
  /** The rows, read for `days`. */
  rows: ISiteRows;
  /** The 90 days. */
  days: ISiteDays;
  /** What was worked out from the rows. */
  figures: ISiteFigures;
  /** What each line of the list of other status pages shows at this moment, by its id. */
  linkedPages: ReadonlyMap<string, ILinkedPageShown>;
  /** The sender whose test email has passed; `null` while none has. */
  provedMailSender: string | null;
  /** What the publishing pass adds. */
  edition: ISiteEdition;
}
