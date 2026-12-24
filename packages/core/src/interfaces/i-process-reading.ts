/**
 * What was read of a live process to tell it from one that reused its PID (M18 task 1358, F3).
 */
export interface IProcessReading {
  /** The start in milliseconds since the epoch (macOS, Windows), or `null` where unavailable or unreadable. */
  startTimeMs: number | null;
  /** The exact Linux identity, `<boot id>:<start ticks>`, or `null` off Linux or when unreadable. */
  ticks: string | null;
}
