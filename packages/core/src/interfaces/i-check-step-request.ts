import type { ISdkModel } from '@stainlex/sdk-model';

import type { ICheckCommandRequest } from './i-check-command-request.js';

/** One check step to run with the commands the target's writer declares for it. */
export interface ICheckStepRequest extends ICheckCommandRequest {
  /** The SDK model the output was written from, which the writer resolves its commands from. */
  model: ISdkModel;
}
