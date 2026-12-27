import type { IGoTestEmbeddedStruct } from './i-go-test-embedded-struct.js';
import type { IGoTestOmission } from './i-go-test-omission.js';

/**
 * One generated test's call of an SDK method (M5b task 466): what it calls, with which arguments, and
 * what of the method's values it leaves out.
 */
export interface IGoTestCall {
  /** The method the test calls, for example `client.Cards.New`. */
  callee: string;
  /** The arguments after the context, before the params struct: path strings and a raw body. */
  positionalArguments: readonly string[];
  /** The params struct's qualified type, for example `acme.CardNewParams`, or `null` when the method takes none. */
  paramsType: string | null;
  /** The struct's fields as gofmt aligns them, each its key with the colon and its value with the comma. */
  fieldRows: ReadonlyArray<readonly string[]>;
  /** The embedded params forms that have a field set, after the struct's own fields. */
  embeddedStructs: readonly IGoTestEmbeddedStruct[];
  /** The standard library packages the values need beyond a test's own, for example `bytes`, `io`. */
  imports: readonly string[];
  /** Whether the method returns a result beside its error, which the call then assigns. */
  hasResult: boolean;
  /** The optional values left out, in field order. */
  leftOut: readonly IGoTestOmission[];
  /** The required values not written, which skip the test, in argument order. */
  blocking: readonly IGoTestOmission[];
  /**
   * The path arguments with no value, in path order. A call with any is never written: an empty
   * argument would fail the SDK's own check before the request, so the test is left out instead.
   */
  unfilledArguments: readonly IGoTestOmission[];
}
