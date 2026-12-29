/** How large a request may be and how long it may take (F50, design part 3 §15). */
export interface IRequestLimits {
  /** The most bytes of a body. */
  maxBodyBytes: number;
  /** How long the body may take to arrive. */
  bodyTimeoutMs: number;
  /** How long the guard and the route may take together. */
  answerTimeoutMs: number;
}
