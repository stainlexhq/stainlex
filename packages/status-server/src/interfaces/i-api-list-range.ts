/** Which part of a list a call wants. */
export interface IApiListRange {
  /** How many entries come before it. */
  offset: number;
  /** The most entries it may have. */
  count: number;
}
