/** What one call of an endpoint tool may use, besides the time and the characters a run of code may (`code-limits.ts`). */
export const endpointLimits = {
  /** How many calls run at once, for each program of code that may (`--max-code-runs`). They wait more than they work. */
  callsPerCodeRun: 4,
  /** How many bytes of an answer are read. Each call that runs may keep as many in memory. */
  answerBytes: 8 * 1024 * 1024,
  /** How many bytes a file the API answers with may have to be handed on. */
  fileBytes: 5 * 1024 * 1024,
  /** How many events of a stream are collected. */
  streamEvents: 1000,
  /** How long a stream is listened to. Many clients give up on a call after a minute. */
  streamMilliseconds: 45_000,
  /** How many redirects of the API are followed. */
  redirects: 5,
  /** How many characters say why arguments do not fit. */
  problemCharacters: 2000,
  /** How many characters of models one tool's input schema may define. */
  definitionCharacters: 16_000,
};
