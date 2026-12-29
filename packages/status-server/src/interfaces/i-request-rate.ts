/** How many requests may come in how long a time (F50, design appendix §D). */
export interface IRequestRate {
  /** The most requests in one window. */
  maxRequests: number;
  /** How long a window lasts, from the first request in it. */
  windowMs: number;
}
