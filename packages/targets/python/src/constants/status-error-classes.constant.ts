import type { IStatusErrorClass } from '../interfaces/i-status-error-class.js';

/** The status errors the client maps a status to, in the stock mapper's order (`I _client.py:209-237@12b6674`). */
export const statusErrorClasses: readonly IStatusErrorClass[] = [
  { status: 400, errorClassName: 'BadRequestError' },
  { status: 401, errorClassName: 'AuthenticationError' },
  { status: 403, errorClassName: 'PermissionDeniedError' },
  { status: 404, errorClassName: 'NotFoundError' },
  { status: 409, errorClassName: 'ConflictError' },
  { status: 422, errorClassName: 'UnprocessableEntityError' },
  { status: 429, errorClassName: 'RateLimitError' },
];

/** The class the client raises for each status, as SDKJSON lists them (F45, M20 task 1573). */
export const errorClassNamesByStatus: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    statusErrorClasses.map(({ status, errorClassName }) => [String(status), errorClassName]),
  ),
  '5XX': 'InternalServerError',
  default: 'APIStatusError',
};
