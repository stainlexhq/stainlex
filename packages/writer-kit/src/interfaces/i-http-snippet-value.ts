import type { IParameterModel } from '@stainlex/sdk-model';

import type { TestValue } from './i-test-value.js';

/** One value a curl snippet sends, with the parameter that says where it goes (F36, task 716). */
export interface IHttpSnippetValue {
  /** The parameter: its wire name and location. */
  parameter: IParameterModel;
  /** The value. */
  value: TestValue;
}
