import type { IGoTestOmission } from './i-go-test-omission.js';

/** One value a generated Go call writes (M5b task 466): its Go expression, and what it imports. */
export interface IGoTestArgument {
  /** The expression, for example `acme.F("name")` or `acme.Int(0)`. */
  expression: string;
  /** The packages the expression needs: `bytes` and `io` for a file, `time` for a date, the SDK's `shared` for its models. */
  imports: readonly string[];
  /** The optional fields left out of an object the expression writes, in the order met. */
  leftOut: readonly IGoTestOmission[];
}
