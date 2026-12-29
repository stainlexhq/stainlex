import type { LocalTimeService } from '../services/local-time.service.js';
import type { UptimeService } from '../services/uptime.service.js';
import type { UptimeDayService } from '../services/uptime-day.service.js';

/** What works out a part's uptime by month, step by step (F50, design part 2 §8.4). */
export interface IUptimeFigures {
  /** Cuts the days in the page's time zone. */
  readonly localTimes: LocalTimeService;
  /** Works out what each day was like. */
  readonly uptimeDays: UptimeDayService;
  /** Makes one figure of a month's days. */
  readonly uptimes: UptimeService;
}
