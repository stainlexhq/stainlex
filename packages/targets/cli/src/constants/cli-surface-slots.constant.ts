import { GoSurface } from '@stainlex/target-go/naming';

/**
 * How each Go surface gives a value's JSON as the API sent it: the one difference between the two that a
 * command's code meets (M10 design §3.2, D201). v2's response structs have `RawJSON`; v1's have it on
 * their `JSON` metadata.
 */
export const rawJsonAccessors: Readonly<Record<GoSurface, string>> = {
  [GoSurface.v1]: '.JSON.RawJSON()',
  [GoSurface.v2]: '.RawJSON()',
};
