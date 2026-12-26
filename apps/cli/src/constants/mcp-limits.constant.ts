/**
 * How often a running or queued tool call that asked for progress hears that it is alive, in milliseconds (M11 design
 * v2, D217). It never touches a result.
 */
export const heartbeatIntervalMs = 10_000;

/**
 * The most text a tool result carries, in characters, the document and the command's error output together; what does
 * not fit goes to a file (M11 design v2 §5.1, D215).
 * It sits under Claude Code's own 50,000-character spill.
 */
export const resultCharacterLimit = 40_000;
