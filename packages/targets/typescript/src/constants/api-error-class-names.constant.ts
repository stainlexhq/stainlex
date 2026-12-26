/**
 * The error classes `runtime/src/core/error.ts` exports besides its root `<Client>Error`, in the order
 * a Stainless SDK re-exports them from its entry point and attaches them to its client class (F16).
 *
 * @remarks
 * The runtime file is the definition; this list is what the generated `index.ts` and `client.ts` name,
 * and its spec fails when the two disagree. The root class is left out because its name depends on
 * the client.
 */
export const apiErrorClassNames: readonly string[] = [
  'APIError',
  'APIConnectionError',
  'APIConnectionTimeoutError',
  'APIUserAbortError',
  'NotFoundError',
  'ConflictError',
  'RateLimitError',
  'BadRequestError',
  'AuthenticationError',
  'InternalServerError',
  'PermissionDeniedError',
  'UnprocessableEntityError',
];

/**
 * The class `APIError.generate` in `runtime/src/core/error.ts` raises for each status, as SDKJSON lists them (F45, M20
 * task 1573). Its spec fails when the two disagree.
 */
export const apiErrorClassNamesByStatus: Readonly<Record<string, string>> = {
  '400': 'BadRequestError',
  '401': 'AuthenticationError',
  '403': 'PermissionDeniedError',
  '404': 'NotFoundError',
  '409': 'ConflictError',
  '422': 'UnprocessableEntityError',
  '429': 'RateLimitError',
  '5XX': 'InternalServerError',
  default: 'APIError',
};
