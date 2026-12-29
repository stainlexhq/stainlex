/** A reading call that a person can try on the screen "API" (F50, D264). */
export interface ITrialCall {
  /** Its path on our own host, with `{name}` for each part that the person fills in. */
  path: string;
  /** The names of what the person can fill in: the parts of the path, and what stands after the `?`. */
  parameters: readonly string[];
}

/** A reading call, ready to be sent. */
export interface ITrialRequest {
  /** Its address on our own host. */
  address: string;
  /** How it is sent. */
  request: RequestInit;
}
