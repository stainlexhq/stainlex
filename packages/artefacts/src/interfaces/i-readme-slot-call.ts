import type { IReadmeExampleModel } from '@stainlex/sdk-model';
import type { IMethodCall } from '@stainlex/writer-kit';

/**
 * One README example slot, with the call it renders to.
 */
export interface IReadmeSlotCall {
  /** The slot's example from the SDK model: its name, `assign_to`, `response_property` and the rest. */
  example: IReadmeExampleModel;
  /** The example rendered as a call against the generated SDK. */
  call: IMethodCall;
}
