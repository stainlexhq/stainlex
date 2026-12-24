import type { IDashboardUptime } from '../interfaces/i-dashboard-uptime.js';

/** How many of a check's newest failure details the dashboard reads per location and shows (design 2 §9 item 3). */
export const dashboardFailureDetailKept = 5;

/** The whole UTC days each uptime window spans, ending with the history's newest day (design §4.7). */
export const dashboardUptimeWindowDays: Readonly<Record<keyof IDashboardUptime, number>> = {
  lastDay: 1,
  lastWeek: 7,
  lastMonth: 30,
};

/** The dashboard's index page under `--out` (appendix §C.1). */
export const dashboardIndexPath = 'index.html';

/** The folder of the check pages under `--out`, one `<check>.html` each (appendix §C.1). */
export const dashboardCheckDirectory = 'checks';

/** Raised (Warning) when a dashboard page cannot be written (appendix §E). */
export const dashboardUnwritableCode = 'Monitor/DashboardUnwritable';
