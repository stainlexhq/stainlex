/**
 * The Postman API's default base URL, used when `--api-url` is not given.
 *
 * @remarks
 * The default server of the collection endpoints' pages (F49 design 2 section 5.1); EU teams pass
 * `https://api.eu.postman.com`.
 */
export const postmanApiBaseUrl = 'https://api.postman.com';

/** The `user-agent` header every Postman API request carries: fixed, with no version and no machine data. */
export const postmanApiUserAgent = 'stainlex-postman';

/** How long a read (`GET`) may take, in milliseconds. */
export const postmanApiTimeoutMs = 30_000;

/** How long a write (`PUT`, `POST`) may take, in milliseconds: Postman answers a write synchronously. */
export const postmanApiWriteTimeoutMs = 300_000;

/** How many times one request is retried after a 429, at most. */
export const postmanApiMaxRetries = 2;

/** The longest `Retry-After` a push waits for, in seconds; a longer wait fails at once. */
export const postmanApiMaxRetryWaitSeconds = 60;

/** The wait, in seconds, when a 429 names none. */
export const postmanApiDefaultRetryWaitSeconds = 60;

/** The largest collection Postman accepts, in bytes (100 MB; read as 100 MiB, the larger reading). */
export const postmanApiMaxCollectionBytes = 100 * 1024 * 1024;

/** The `error.name` of a 429 that means the monthly quota is spent, which no wait cures. */
export const postmanServiceLimitExhaustedName = 'serviceLimitExhausted';

/** The most characters of Postman's error `name` or `title` a message quotes (fix round 1). */
export const postmanApiMaxErrorNameLength = 80;
