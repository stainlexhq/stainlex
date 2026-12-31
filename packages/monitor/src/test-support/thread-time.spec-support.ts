/**
 * Reads how long this thread has worked. A spec that proves a step quick compares two readings: the time in which a busy
 * machine lets other programs run is in neither, as it would be on a clock.
 *
 * @returns the processor time of this thread so far, in milliseconds.
 */
export function readThreadTimeMs(): number {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
}
