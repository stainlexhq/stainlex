/** How long one request to the API may take when submitted code makes it, in seconds. */
export const requestLimitSeconds = 30;

/** How long one run of submitted code may take, in seconds. */
export const runLimitSeconds = 300;

/** What one run of submitted code may use. */
export const sandboxLimits = {
  /** How long it may take, its start and type check included. */
  runMilliseconds: runLimitSeconds * 1000,
  /** How long one request may take, from its arrival at the gate to the end of its answer. */
  requestMilliseconds: requestLimitSeconds * 1000,
  /** How many characters of its result reach the model. */
  resultCharacters: 100_000,
  /** The V8 heap. The type check loads the SDK's declarations, so it is more than a small script needs. */
  heapMegabytes: 512,
};
