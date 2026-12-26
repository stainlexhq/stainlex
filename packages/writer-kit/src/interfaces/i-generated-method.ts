import type { IGeneratedMember } from './i-generated-member.js';
import type { IGeneratedType } from './i-generated-type.js';

/**
 * A method of a generated SDK, read back from its source (F45, M20 task 1570).
 */
export interface IGeneratedMethod {
  /** Its name: `create`, `New`. */
  name: string;
  /** Where a name in its signature is looked up first: the file that declares it. */
  scope: string;
  /** The signature as the source writes it, on one line, without the body. */
  text: string;
  /** Every argument, the request options among them, in order. */
  parameters: readonly IGeneratedMember[];
  /** What it returns: one type, or each of Go's results. */
  returns: readonly IGeneratedType[];
}
