import type { IDerivedCallValue } from './i-derived-call-value.js';
import type { MethodCallValues } from './i-method-call-values.js';
import type { ITestOmittedValue } from './i-test-omitted-value.js';

/**
 * The values one method's snippet sends through the shared call, as `CodeSnippetService` resolves
 * them (F36).
 */
export interface ISnippetValues {
  /** The README example's values, as JSON keyed by wire name; `null` when the values are derived. */
  exampleValues: MethodCallValues | null;
  /** The derived values, for the shared call; none for an example. */
  derivedValues: IDerivedCallValue[];
  /** The derived fields of the models the body composes, which no parameter lists, by wire name. */
  composedNames: string[];
  /** The required values no snippet can send, which leave the snippet out, in the order met. */
  blocking: ITestOmittedValue[];
}
