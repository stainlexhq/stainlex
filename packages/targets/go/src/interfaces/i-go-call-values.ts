import type { IGoSampleOwner } from './i-go-sample-owner.js';
import type { IGoTestOmissions } from './i-go-test-omissions.js';
import type { IGoTestValueSource } from './i-go-test-value-source.js';

/** Where the values of one params struct in a Go call come from, and where what is left out goes. */
export interface IGoCallValues {
  /** The struct. */
  owner: IGoSampleOwner;
  /** The values. */
  source: IGoTestValueSource;
  /** What is left out, added to. */
  omissions: IGoTestOmissions;
}
