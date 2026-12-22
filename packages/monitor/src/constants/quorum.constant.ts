/** Raised (Warning) when the quorum could not be read or claimed, so the location alerted alone (appendix §E). */
export const quorumUnavailableCode = 'Monitor/QuorumUnavailable';

/** The digits a claim's `seq` is zero-padded to in its key, so the keys of a check sort by `seq` (appendix §C.3). */
export const alertClaimSeqDigits = 10;

/**
 * How many of a check's newest claims the dashboard shows and retention keeps in an object or file store: the newest
 * claim is always among them, so pruning never changes what the quorum reads.
 */
export const alertClaimsKept = 10;

/**
 * How long the quorum may take before the alerts (design 2 §9 item 8): every check it has not settled by then alerts
 * alone. An engineering default, as the channels' own timeouts.
 */
export const quorumSettleTimeoutMs = 10_000;

/** The most claim reads and writes in flight at once, so a storm of changes cannot flood the store. */
export const quorumClaimConcurrency = 10;
