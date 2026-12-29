/**
 * How often a run writes what its checks have found so far, in milliseconds (F50, appendix 2 §G). A run that ends sooner
 * writes once, at its end, as before.
 */
export const partialWriteIntervalMs = 15_000;

/** How long one of those writes may take before the run gives it up and makes no other, in milliseconds. */
export const partialWriteTimeoutMs = 10_000;

/**
 * The least time between two writes of the same object, in milliseconds: Cloud Storage and R2 take one a second and may
 * answer 429 to more (https://docs.cloud.google.com/storage/quotas and
 * https://developers.cloudflare.com/r2/platform/limits/, retrieved 2026-12-29).
 */
export const sameObjectWriteGapMs = 1000;
