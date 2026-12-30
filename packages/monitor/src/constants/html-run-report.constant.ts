import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import { MonitorNotificationStatus } from '../enums/monitor-notification-status.enum.js';
import { MonitorStepStatus } from '../enums/monitor-step-status.enum.js';
import type { IHtmlStatusMark } from '../interfaces/i-html-status-mark.js';
import { monitorThemeStyle } from './monitor-theme.constant.js';

/** The run report's own rules, after the shared theme: the facts, the check sections, the step cards. */
const runReportRules = [
  '.facts{display:grid;grid-template-columns:repeat(auto-fit,minmax(11rem,1fr));gap:var(--space-3) var(--space-6);',
  'margin:var(--space-6) 0 0;padding:var(--space-4) 0;border-top:1px solid var(--color-line);',
  'border-bottom:1px solid var(--color-line);font-size:var(--fs-sm)}',
  '.facts dt{color:var(--color-text-muted);font-size:var(--fs-xs)}.facts dd{margin:0;overflow-wrap:anywhere}',
  '.check{margin-top:var(--space-12);border-top:2px solid var(--color-line-strong);padding-top:var(--space-4)}',
  '.check.failed{border-top-color:var(--fail)}',
  '.check h2{margin:0;display:flex;flex-wrap:wrap;align-items:baseline;gap:var(--space-2) var(--space-4);',
  'overflow-wrap:anywhere}',
  '.check h2 .st{font-size:var(--fs-sm);letter-spacing:0}',
  '.check .sub{margin:var(--space-2) 0 0;color:var(--color-text-muted);font-size:var(--fs-sm)}',
  '.check .sub strong{color:var(--color-text);font-weight:var(--fw-semibold)}',
  '.counts,.resp{display:flex;flex-wrap:wrap;gap:var(--space-1) var(--space-6);font-size:var(--fs-sm);',
  'margin:var(--space-3) 0}',
  '.counts div,.resp div{display:flex;gap:var(--space-2)}',
  '.counts dt,.resp dt{color:var(--color-text-muted)}.counts dd,.resp dd{margin:0}',
  '.steps{list-style:none;margin:var(--space-6) 0 0;padding:0}',
  '.step{border:1px solid var(--color-line);border-radius:var(--radius-lg);margin-bottom:var(--space-3);',
  'background:var(--color-surface)}',
  '.step.failed{border-color:var(--fail);background:var(--fail-tint)}',
  '.step.notRun,.step.skipped{background:var(--color-surface-raised)}',
  '.step>header{display:grid;grid-template-columns:2rem 1fr auto;gap:var(--space-1) var(--space-3);',
  'padding:var(--space-3) var(--space-4);align-items:baseline}',
  '.step .ix{color:var(--color-text-muted);font-size:var(--fs-sm)}',
  '.step h3{margin:0;font-size:var(--fs-base);overflow-wrap:anywhere}',
  '.step .req{grid-column:2/-1;margin:0;font-family:var(--font-mono);font-size:var(--fs-xs);',
  'color:var(--color-text-muted);overflow-wrap:anywhere}',
  '.step .req b{color:var(--color-text);font-weight:var(--fw-semibold)}',
  '.step .body{padding:0 var(--space-4) var(--space-4) calc(var(--space-4) + 2rem + var(--space-3))}',
  '.step .resp{margin-top:0}',
  '.failure{margin:0 0 var(--space-3);color:var(--fail);font-weight:var(--fw-semibold);font-size:var(--fs-sm)}',
  '.asserts td code{overflow-wrap:anywhere}',
  '.asserts .actual-fail{color:var(--fail);font-weight:var(--fw-semibold)}',
  '.asserts td,.asserts th{padding:var(--space-2) var(--space-3)}',
  '.asserts tr:last-child td{border-bottom:0}',
  '.more{margin-top:var(--space-4)}',
  '.extra{font-size:var(--fs-sm);margin:var(--space-3) 0 0}.extra>span{color:var(--color-text-muted)}',
  '.retry{margin:var(--space-3) 0 0;font-size:var(--fs-sm);max-width:var(--container-narrow)}',
  '.toc td,.toc th{white-space:nowrap}',
  '@media (max-width:640px){',
  '.step>header{grid-template-columns:1.5rem 1fr}',
  '.step>header .st{grid-column:2}',
  '.step .body{padding-left:var(--space-4)}',
  '.asserts thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}',
  '.asserts,.asserts tbody,.asserts tr,.asserts td{display:block}',
  '.asserts tr{padding:var(--space-2) 0;border-bottom:1px solid var(--color-line)}',
  '.asserts td{border:0;padding:var(--space-1) 0}',
  '.asserts td[data-label]::before{content:attr(data-label) " ";color:var(--color-text-muted);font-size:var(--fs-xs)}',
  '}',
];

/**
 * The HTML run report's only styling, inline in its `<head>`: the shared monitor theme, then the report's own rules
 * (design §4.11, the approved run-report mockup). No external asset, no script (F48, the 2026-12-11 "View full run"
 * note).
 */
export const htmlReportStyle = [monitorThemeStyle, ...runReportRules].join('\n');

/** What a step or an assertion status reads as on the page. */
export const htmlStepStatusMarks: Readonly<Record<MonitorStepStatus, IHtmlStatusMark>> = {
  [MonitorStepStatus.passed]: { text: 'Passed', markClass: 'pass' },
  [MonitorStepStatus.failed]: { text: 'Failed', markClass: 'fail' },
  [MonitorStepStatus.skipped]: { text: 'Skipped', markClass: 'muted' },
  [MonitorStepStatus.notRun]: { text: 'Not run', markClass: 'muted' },
};

/** What a Slack message's status reads as on the page. */
export const htmlNotificationStatusMarks: Readonly<
  Record<MonitorNotificationStatus, IHtmlStatusMark>
> = {
  [MonitorNotificationStatus.sent]: { text: 'Sent', markClass: 'pass' },
  [MonitorNotificationStatus.failed]: { text: 'Failed', markClass: 'fail' },
  [MonitorNotificationStatus.notSent]: { text: 'Not sent', markClass: 'muted' },
};

/** What an alert delivery's status reads as on the page. */
export const htmlDeliveryStatusMarks: Readonly<Record<DeliveryStatus, IHtmlStatusMark>> = {
  [DeliveryStatus.sent]: { text: 'Sent', markClass: 'pass' },
  [DeliveryStatus.failed]: { text: 'Failed', markClass: 'fail' },
  [DeliveryStatus.notSent]: { text: 'Not sent', markClass: 'muted' },
  [DeliveryStatus.deduplicated]: { text: 'Sent by another location', markClass: 'muted' },
};

/** The mark class of a check's status; its word is the Slack card's (`SlackCardService.describeStatus`). */
export const htmlCheckStatusMarkClasses: Readonly<Record<MonitorCheckStatus, string>> = {
  [MonitorCheckStatus.passed]: 'pass',
  [MonitorCheckStatus.failed]: 'fail',
  [MonitorCheckStatus.skipped]: 'muted',
  [MonitorCheckStatus.notRun]: 'muted',
};

/** What stands in a table cell that has no value. */
export const htmlEmptyCell = '&ndash;';

/** The page's last line before the tail: where it came from and why it opens anywhere. */
export const htmlReportFooter =
  '<footer class="wrap foot"><p>Written by <code>stainlex monitor run</code> at the end of the run. Every value on ' +
  'this page is inline, so it opens from a file, a bucket download or any static host.</p></footer>';

/** The report's last lines. */
export const htmlReportTail = '</body>\n</html>\n';
