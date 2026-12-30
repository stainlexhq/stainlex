import type { IGoParamsField } from './i-go-params-field.js';
import type { IGoSampleOwner } from './i-go-sample-owner.js';
import type { IGoSdkContext } from './i-go-sdk-context.js';
import type { IGoTestOmission } from './i-go-test-omission.js';

/** Where a Go sample or test writes a value (R-M). */
export interface IGoSamplePosition {
  /** The field, its type narrowed to a list's item or a map's value inside one. */
  field: IGoParamsField;
  /** The struct that holds the field. */
  owner: IGoSampleOwner;
  /** The SDK. */
  context: IGoSdkContext;
  /** What is left out of the objects on the way, added to. */
  leftOut: IGoTestOmission[];
}
