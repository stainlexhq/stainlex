import type { IParameterModel } from '@stainlex/sdk-model';

import type { TestValue } from './i-test-value.js';

/** One value an HTTP snippet sends, with the parameter that says where it goes (F36, task 716). */
export interface IHttpSnippetValue {
  /** The parameter, or a field of a model the body composes: its wire name and location. */
  parameter: Pick<IParameterModel, 'location' | 'wireName'>;
  /** The value. */
  value: TestValue;
}
