/** One changed timeout or retry default, as a generated commit message lists it (D273). */
export interface IChangedDefault {
  /** What changed, such as `client.timeoutMs`. */
  readonly name: string;
  /** The value before: a number, or `none`. */
  readonly from: string;
  /** The value after. */
  readonly to: string;
}
