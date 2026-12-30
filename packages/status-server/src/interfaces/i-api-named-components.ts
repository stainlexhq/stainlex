import type { IClaimedStatus } from '@stainlex/status';

/** The components that the body of a call names, in the two ways it can. */
export interface IApiNamedComponents {
  /** Those with a status, from the object `components`. */
  components: readonly IClaimedStatus[];
  /** Those without: `component_ids`, and `components` when it is a list. `undefined` when neither was sent. */
  listedIds: readonly string[] | undefined;
}
