import type { IGoParamsField } from './i-go-params-field.js';

/** A params field, or a property of a model one holds, whose value a Go sample writes (R-M). */
export interface IGoSampleField extends IGoParamsField {
  /** Whether it is the list or map its method sends whole, which v1 declares bare (`findWholeBody`). */
  isWholeBody?: boolean;
}
