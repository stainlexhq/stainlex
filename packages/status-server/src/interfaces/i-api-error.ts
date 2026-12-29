/**
 * What the API answers when it does not do what was asked: `ApiV1_ErrorEntity` of the
 * [REST API reference](https://developer.statuspage.io/) (version 1.0.0, retrieved 2026-12-29).
 *
 * @remarks
 * The reference documents this one key for 400, 401, 404 and 422. That 403, 405, 413 and 429 have the same shape at
 * Statuspage is UNCONFIRMED.
 */
export interface IApiError {
  /** What is wrong, and what helps. */
  message: string;
}
