import type { IGoSampleField } from './i-go-sample-field.js';
import type { IGoSampleOwner } from './i-go-sample-owner.js';
import type { IGoSdkContext } from './i-go-sdk-context.js';

/** Where a Go sample writes a value (R-M). */
export interface IGoSamplePosition {
  /** The field, its type narrowed to a list's item or a map's value inside one. */
  field: IGoSampleField;
  /** The struct that holds the field. */
  owner: IGoSampleOwner;
  /** The SDK. */
  context: IGoSdkContext;
}
