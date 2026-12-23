/** One answer of the fake Postman API as a spec reads it. */
export interface IFakePostmanReply<TAnswer> {
  /** The HTTP status. */
  status: number;
  /** The `Retry-After` header, when the answer has one. */
  retryAfter: string | undefined;
  /** The parsed JSON body. */
  json: TAnswer;
}
