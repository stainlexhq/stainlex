import type { IParameterModel } from '@stainlex/sdk-model';

import type { ICliFlag } from './i-cli-flag.js';

/** A request flag and the method parameter it was mapped from. */
export interface ICliFlagParameter {
  /** The flag. */
  flag: ICliFlag;
  /** The parameter. */
  parameter: IParameterModel;
}
