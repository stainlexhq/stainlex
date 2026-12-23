/** One scripted failure the fake Postman API answers instead of serving a request (spec support). */
export interface IFakePostmanFailure {
  /** The HTTP status to answer. */
  status: number;
  /** The response headers besides `content-type`, for example `Retry-After`. */
  headers: Record<string, string>;
  /** Postman's error `name`, as `{ error: { name, message } }` carries it. */
  errorName: string;
  /** Postman's error `message`. */
  message: string;
}
