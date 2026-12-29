const HUNDREDTHS_PER_PERCENT = 100;

/**
 * Writes an uptime as the page shows it.
 *
 * @param percent - the uptime in per cent.
 * @returns `99.98%`, rounded down, so that 100% always means that no outage was counted.
 */
export function formatPercent(percent: number): string {
  // The figure may be a hair under its last decimal, as 99.99 * 100 is.
  const hundredths = Math.floor(percent * HUNDREDTHS_PER_PERCENT + 1e-6);
  return hundredths % HUNDREDTHS_PER_PERCENT === 0
    ? `${hundredths / HUNDREDTHS_PER_PERCENT}%`
    : `${(hundredths / HUNDREDTHS_PER_PERCENT).toFixed(2)}%`;
}
