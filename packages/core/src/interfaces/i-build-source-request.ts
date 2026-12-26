import type { IBuildRequest } from './i-build-request.js';

/**
 * What the source stages of a run read: where stainlex was run, the overrides and the flags the
 * discovery and the spec loader take. A build request is one; so is a `migrate` request, which
 * builds nothing.
 */
export type IBuildSourceRequest = Pick<
  IBuildRequest,
  | 'startDirectory'
  | 'configOverride'
  | 'specOverrides'
  | 'isVerbose'
  | 'isHistoricalRevision'
  | 'allowRemoteRefs'
  | 'scratchOutputRoot'
  | 'selectedTargets'
  | 'plannedProject'
>;
