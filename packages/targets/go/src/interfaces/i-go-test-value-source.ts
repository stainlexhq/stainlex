import type { IParameterModel } from '@stainlex/sdk-model';
import type { TestValue } from '@stainlex/writer-kit';

/**
 * Where a generated Go test's values come from (M5b task 466): derived from the types for an endpoint
 * test, or a README example's params for the client and usage tests.
 */
export interface IGoTestValueSource {
  /** Whether the test fills the optional fields as well as the required ones. */
  includesOptional: boolean;
  /**
   * Whether a value of any shape is written, as a sample's is (`GoSampleValueService`, R-M); absent for a
   * generated test, which writes scalars alone.
   */
  writesEveryShape?: boolean;
  /**
   * Whether the source sets a parameter at all: an endpoint test's source sets every one, a README
   * example only the params it lists.
   *
   * @param parameter - a path argument or a params field.
   * @returns whether the test sets it.
   */
  isSet(parameter: IParameterModel): boolean;
  /**
   * Gives a parameter its value.
   *
   * @param parameter - a path argument or a params field.
   * @returns the value, the value with no valid derivation that leaves it out, or `null` when the
   *   source gives none.
   */
  resolveValue(parameter: IParameterModel): TestValue | null;
}
