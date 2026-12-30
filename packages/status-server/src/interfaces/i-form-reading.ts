import type { ITypedForm } from './i-typed-form.js';

/** What came of reading a sent form. */
export interface IFormReading<TValue> {
  /** The form as it was filled in, with what does not fit. */
  typed: ITypedForm;
  /** What it says; `null` when something does not fit. */
  value: TValue | null;
}
