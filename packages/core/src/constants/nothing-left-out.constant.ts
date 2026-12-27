import type { ITargetSkipOutcome } from '../interfaces/i-target-skip-outcome.js';

/** The part of a target's outcome that lists what was left out, for a target nothing was left out of. */
export const nothingLeftOut: Pick<
  ITargetSkipOutcome,
  'mcpHiddenMembers' | 'mcpOmissions' | 'readmeFallbacks' | 'skippedMembers'
> = { skippedMembers: [], mcpHiddenMembers: [], mcpOmissions: [], readmeFallbacks: [] };
