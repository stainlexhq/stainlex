/** A component whose checks fail, as a query gives it. */
export interface IFailingSignalRow {
  /** The component. */
  componentId: string;
  /** Since when, in milliseconds since 1970. */
  failingSince: number;
}
