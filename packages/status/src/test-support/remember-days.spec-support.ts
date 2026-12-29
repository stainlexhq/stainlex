import type { ILocalDay } from '../interfaces/i-local-day.js';
import { LocalTimeService } from '../services/local-time.service.js';

type CutLatestDays = LocalTimeService['cutLatestDays'];

const originalService = new LocalTimeService({ now: (): Date => new Date(0) });
const cutLatestDays: CutLatestDays = originalService.cutLatestDays.bind(originalService);

/**
 * Lets the 90 days of a moment be cut once in a test file: that takes longer than all the rest of a merge, and a search makes
 * hundreds of thousands. {@link forgetDays} ends it. No Vitest mock does it, because one keeps every call.
 */
export function rememberDays(): void {
  const known = new Map<string, ILocalDay[]>();
  replaceCutLatestDays((count, now, zoneId) => {
    const key = [count, now, zoneId].join();
    const days = known.get(key) ?? cutLatestDays(count, now, zoneId);
    known.set(key, days);
    return days;
  });
}

/** Lets days be cut each time again. */
export function forgetDays(): void {
  replaceCutLatestDays(cutLatestDays);
}

/** Puts another method into the class. */
function replaceCutLatestDays(replacement: CutLatestDays): void {
  LocalTimeService.prototype.cutLatestDays = replacement;
}
