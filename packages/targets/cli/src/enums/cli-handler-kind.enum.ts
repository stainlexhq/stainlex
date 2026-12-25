/** How a command calls the SDK and shows its result (M10 design §3.2). */
export enum CliHandlerKind {
  /** Calls the method once and shows its result, if it has one. */
  plain = 'plain',
  /** Reads every page through `<Method>AutoPaging`, one item at a time. */
  paginated = 'paginated',
  /** Writes a file response to `--output`, else to stdout. */
  binaryResponse = 'binaryResponse',
  /** Reads `<Method>Streaming` and prints one event per line (UNCONFIRMED, U-3). */
  streaming = 'streaming',
}
