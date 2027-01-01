import type { ISdkDefaultChange } from '../interfaces/i-sdk-default-change.js';

/**
 * Says what changed in one default, the same words wherever a person reads it: `stainlex diff`, the preview comment,
 * the commit message and the release PR (D273).
 *
 * @param change - the default on both sides.
 * @returns for example `client.timeoutMs: 60000 to 30000`; `none` stands for a side that sets no value.
 */
export const describeDefaultChange = ({
  subject,
  field,
  baseValue,
  headValue,
}: ISdkDefaultChange): string =>
  `${subject}.${field}: ${baseValue ?? 'none'} to ${headValue ?? 'none'}`;
