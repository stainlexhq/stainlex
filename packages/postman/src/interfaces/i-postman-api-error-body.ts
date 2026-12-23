/** The `error` of a Postman API error body: the two fields the client reads to tell failures apart. */
export interface IPostmanApiError {
  /** The error's machine name, such as `rateLimited` or `serviceLimitExhausted`. */
  name?: string;
  /** The error's title, which some routes use where others use `name`. */
  title?: string;
}

/** The body of a Postman API error answer, narrowed to what the client reads. */
export interface IPostmanApiErrorBody {
  /** The error, when the body has one. */
  error?: IPostmanApiError;
}
