import type { IParameterModel } from '@stainlex/sdk-model';

import type { TestValue } from './i-test-value.js';

/** What a snippet's value is found by: a parameter, or a field of a model the body composes. */
export type SnippetField = Pick<
  IParameterModel,
  'example' | 'location' | 'name' | 'type' | 'wireName'
>;

/**
 * Where a snippet's values come from, for a profile that writes its own call (F36): the method's
 * README example, or each parameter's value derived from its type when it is asked for.
 *
 * @remarks
 * Asked per parameter, so a profile that writes only some shapes (Go's scalars) never has the others
 * derived.
 */
export interface ISnippetValueSource {
  /** Whether optional parameters the source sets are sent too: an example's are, derived ones are not. */
  includesOptional: boolean;
  /**
   * Whether the source sets a parameter: a README example only the params it lists, a derivation
   * every one.
   *
   * @param parameter - a path argument or a params field.
   */
  isSet(parameter: SnippetField): boolean;
  /**
   * Gives a parameter its value.
   *
   * @param parameter - a path argument or a params field.
   * @returns the value, the value with no valid derivation that leaves it out, or `null` when the
   *   source gives none.
   */
  resolveValue(parameter: SnippetField): TestValue | null;
}
