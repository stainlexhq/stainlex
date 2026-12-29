import { describe, expect, it } from 'vitest';

import * as monitor from './index.js';
import type { IChartBar } from './index.js';
import type { IDashboardCheckLocation } from './interfaces/i-dashboard-check-location.js';
import type { IRunHistoryDay } from './interfaces/i-run-history-day.js';

/** The daily bars of the dashboard as written before the neutral bar input: two locations over four days. */
const dailyBarsBeforeTheSplit =
  '<div class="days"><div class="lrow"><span class="lname">eu&lt;1&gt;</span><div class="bars" role="img" ' +
  'aria-label="eu&lt;1&gt;: 4 days, 1 with failures; see the list below."><span class="d"><span class="p"></span>' +
  '</span><span class="d"><span class="f" style="height:25.0%"></span><span class="p"></span><span class="m"></span>' +
  '</span><span class="d"><span class="e"></span></span><span class="d"><span class="e"></span></span></div></div>' +
  '<div class="lrow"><span class="lname">us</span><div class="bars" role="img" aria-label="us: 4 days, 0 with ' +
  'failures; see the list below."><span class="d"><span class="e"></span></span><span class="d"><span class="e">' +
  '</span></span><span class="d"><span class="e"></span></span><span class="d"><span class="e"></span></span></div>' +
  '</div></div><div class="axis" aria-hidden="true"><span>2026-12-01</span><span>2026-12-04</span></div>';

const days: IRunHistoryDay[] = [
  { date: '2026-12-01', runs: 4, failures: 0, missedRuns: 0, latencyBuckets: [] },
  { date: '2026-12-02', runs: 4, failures: 1, missedRuns: 1, latencyBuckets: [] },
  { date: '2026-12-03', runs: 0, failures: 0, missedRuns: 0, latencyBuckets: [] },
];

/** A check at a location with the given days, or none. */
function locate(location: string, withDays: boolean): IDashboardCheckLocation {
  return {
    location,
    summary: withDays ? ({ days } as IDashboardCheckLocation['summary']) : null,
    status: null,
    streak: 0,
    streakSince: null,
    isStreakOpenEnded: false,
    uptime: {} as IDashboardCheckLocation['uptime'],
    p50Ms: null,
    p95Ms: null,
  };
}

describe('page parts', () => {
  it('exports escaping, bars and theme tokens from the package root', () => {
    expect(monitor.HtmlMarkupService).toBeTypeOf('function');
    expect(monitor.HtmlDashboardChartService).toBeTypeOf('function');
    expect(monitor.monitorThemeStyle).toBeTypeOf('string');
    expect(monitor.monitorThemeLightTokens['--color-secondary']).toBe('#0f9d6e');
    expect(Object.keys(monitor.monitorThemeDarkTokens).length).toBeGreaterThan(0);
  });

  it('draws the same dashboard bytes as before the split', () => {
    const charts = new monitor.HtmlDashboardChartService();
    const dates = ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
    const rows: IChartBar[] = [locate('eu<1>', true), locate('us', false)].map(
      ({ location, summary }) => ({ label: location, days: summary?.days ?? [] }),
    );
    expect(charts.renderDailyBars(rows, dates)).toBe(dailyBarsBeforeTheSplit);
  });
});
