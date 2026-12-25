import type { TestValue } from '@stainlex/writer-kit';

import type { ICliFlag } from './i-cli-flag.js';

/** The values a command's generated tests send (M10 task 809). */
export interface ICliTestValues {
  /** Each flag's value, in flag order; a flag with no valid value has none. */
  values: ReadonlyMap<ICliFlag, TestValue>;
  /** Why no valid request can be sent, worded `<name> is <reason>`, or `null`. */
  blockingReason: string | null;
}
