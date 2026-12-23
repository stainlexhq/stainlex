import type { IGoExampleTestTarget } from './i-go-example-test-target.js';
import type { IGoTestCall } from './i-go-test-call.js';

/** A README example a block calls, with the call written from its values. */
export interface IGoReadmeCallSource {
  /** The example, its resource and its method. */
  target: IGoExampleTestTarget;
  /** The call, whose every path argument and required value is written. */
  call: IGoTestCall;
}
