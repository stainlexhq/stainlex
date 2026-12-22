/** Raised (Warning) when the quorum could not be read or claimed, so the location alerted alone (appendix §E). */
export const quorumUnavailableCode = 'Monitor/QuorumUnavailable';

/** The digits a claim's `seq` is zero-padded to in its key, so the keys of a check sort by `seq` (appendix §C.3). */
export const alertClaimSeqDigits = 10;

/** The most claim reads and writes in flight at once, so a storm of changes cannot flood the store. */
export const quorumClaimConcurrency = 10;
