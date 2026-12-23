import type { ISdkModel } from '@stainlex/sdk-model';

/**
 * The SDK model one target's writer writes (task 1313): the SDK model itself, or under
 * `build --skip-unsupported` a copy that leaves out what the target cannot write yet.
 */
export interface ITargetModel {
  /** The target, for example `python`. */
  target: string;
  /** The model its writer, its artefacts and its checks read. */
  model: ISdkModel;
}
