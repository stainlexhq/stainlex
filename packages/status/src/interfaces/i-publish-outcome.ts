import type { PublishResult } from '../enums/publish-result.enum.js';

/** How a publishing pass ended (F50, design part 1 §5.1). */
export interface IPublishOutcome {
  /** What came of it. */
  result: PublishResult;
  /** The serial number of the pages it wrote or, when they are unchanged, confirmed. */
  serial: number;
}
