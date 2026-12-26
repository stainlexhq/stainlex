/** One value a generated Go test writes (M5b task 466): its Go expression, and what it imports. */
export interface IGoTestArgument {
  /** The expression, for example `acme.F("name")` or `acme.Int(0)`. */
  expression: string;
  /** The packages the expression needs: `bytes` and `io` for a file, the SDK's `shared` for its models. */
  imports: readonly string[];
}
