/**
 * The drawing parts of `@stainlex/monitor`'s public surface (F50 task 1700), re-exported whole by `index.ts`: the HTML
 * escaping, the daily bars and the theme the dashboard and the run report share, so another package draws a page the
 * same way. Kept in its own file so the package barrel stays under the file-size cap.
 */
export { HtmlMarkupService } from './services/html-markup.service.js';
export { HtmlDashboardChartService } from './services/html-dashboard-chart.service.js';
export { monitorThemeFonts } from './constants/monitor-theme-fonts.constant.js';
export { monitorThemeStyle } from './constants/monitor-theme.constant.js';
export {
  monitorThemeDarkTokens,
  monitorThemeLightTokens,
} from './constants/monitor-theme-tokens.constant.js';
export type { IChartBar } from './interfaces/i-chart-bar.js';
export type { IMonitorThemeFont } from './interfaces/i-monitor-theme-font.js';
export type { IRedactionSet } from './interfaces/i-redaction-set.js';
