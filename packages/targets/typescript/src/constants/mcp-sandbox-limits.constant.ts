/**
 * What one run of submitted code may use in the generated MCP server (F31, D192). The server and the program in its
 * sandbox read these from the generated `src/code-settings.ts`.
 */
export const mcpSandboxLimits = {
  /** How long a run may take, its start and type check included. */
  runMilliseconds: 300_000,
  /** How many characters of a result reach the model. */
  resultCharacters: 100_000,
  /** The V8 heap. The type check loads the SDK's declarations, so it is more than a small script needs. */
  heapMegabytes: 512,
};
