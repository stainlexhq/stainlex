import { DeliveryStatus } from '../enums/delivery-status.enum.js';
import { MonitorCheckStatus } from '../enums/monitor-check-status.enum.js';
import type { IHtmlStatusMark } from '../interfaces/i-html-status-mark.js';
import type { IRedactionSet } from '../interfaces/i-redaction-set.js';
import { monitorThemeStyle } from './monitor-theme.constant.js';

/**
 * The index's rules: the visually hidden text (the alerts' table captions), the breadcrumb, the run strips, the check
 * rows and the legend.
 */
const indexRules = [
  '.vh{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}',
  '.crumb{font-size:var(--fs-sm);margin-bottom:var(--space-4)}',
  '.notice{margin:var(--space-6) 0 0;padding:var(--space-3) var(--space-4);border:1px solid var(--color-line-strong);',
  'border-left:3px solid var(--color-text-muted);border-radius:var(--radius);max-width:var(--container-narrow);',
  'font-size:var(--fs-sm)}',
  '.strip{display:block;margin-top:var(--space-2)}',
  '.strip .tp{fill:var(--pass-mark)}.strip .tf{fill:var(--fail)}',
  '.strip .ts{fill:none;stroke:var(--color-text-muted);stroke-width:1}',
  '.checks tbody.failing{background:var(--fail-tint)}',
  '.checks tbody.failing tr:first-child th{box-shadow:inset 3px 0 0 var(--fail)}',
  '.checks .lf td{padding-top:0;color:var(--color-text-muted)}',
  '.checks .lf td span{color:var(--color-text)}',
  '.checks tr.main td,.checks tr.main th{border-bottom:0}',
  '.checks .name a{font-weight:var(--fw-semibold)}',
  '.checks .loc{min-width:13.5rem}',
  '.checks .up{width:4.5rem}',
  '.legend .k{display:inline;vertical-align:middle;margin:0 var(--space-1) 0 0}',
  '.legend{display:flex;flex-wrap:wrap;gap:var(--space-2) var(--space-6);margin:var(--space-4) 0 0;padding:0;',
  'list-style:none}',
  '@media (max-width:760px){',
  '.checks thead{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}',
  '.checks,.checks tbody{display:block}',
  '.checks tbody{border:1px solid var(--color-line-strong);border-radius:var(--radius-lg);',
  'margin-bottom:var(--space-4);overflow:hidden}',
  '.checks tbody.failing tr:first-child th{box-shadow:inset 0 3px 0 var(--fail)}',
  '.checks tr.main{display:grid;grid-template-columns:repeat(3,1fr)}',
  '.checks tr.main>*{border:0;padding:var(--space-2) var(--space-3)}',
  '.checks tr.main th{grid-column:1/-1;padding-top:var(--space-3)}',
  '.checks tr.main td.loc{grid-column:span 3;min-width:0}',
  '.checks tr.main td.p95{grid-column:span 3}',
  '.checks td[data-label]::before{content:attr(data-label);display:block;color:var(--color-text-muted);',
  'font-size:var(--fs-xs);font-weight:var(--fw-medium)}',
  '.checks .num{text-align:left}',
  '.checks tr.lf{display:block}',
  '.checks tr.lf td{display:block;border:0;padding:var(--space-2) var(--space-3) var(--space-3)}',
  '}',
];

/** The check page's rules: the facts, the incident box, the daily bars, the latency chart, the failures and the alerts sent. */
const checkPageRules = [
  '.facts{display:flex;flex-wrap:wrap;gap:var(--space-2) var(--space-8);margin:var(--space-4) 0 0;font-size:var(--fs-sm)}',
  '.facts div{display:flex;gap:var(--space-2)}.facts dt{color:var(--color-text-muted)}.facts dd{margin:0}',
  '.incident{margin:var(--space-6) 0 0;padding:var(--space-3) var(--space-4);border:1px solid var(--color-line-strong);',
  'border-left:3px solid var(--fail);border-radius:var(--radius);background:var(--fail-tint);',
  'max-width:var(--container-narrow);font-size:var(--fs-sm)}',
  '.incident strong{color:var(--fail)}',
  '.days{margin-top:var(--space-4)}',
  '.days .lrow{display:grid;grid-template-columns:5rem 1fr;gap:var(--space-3);align-items:end;',
  'margin-bottom:var(--space-3)}',
  '.days .lname{font-size:var(--fs-sm);color:var(--color-text-muted);overflow-wrap:anywhere}',
  '.bars{display:flex;gap:3px;height:32px;align-items:stretch}',
  '.bars .d{flex:1;display:flex;flex-direction:column;position:relative}',
  '.bars .f{background:var(--fail)}',
  '.bars .p{background:color-mix(in srgb,var(--pass-mark) 45%,var(--color-surface));flex:1}',
  '.bars .e{flex:1;border-bottom:2px solid var(--color-line-strong)}',
  '.bars .m{position:absolute;left:50%;bottom:-9px;width:5px;height:5px;margin-left:-2.5px;',
  'border:1.5px solid var(--color-text-muted);border-radius:50%}',
  '.axis{display:flex;justify-content:space-between;font-size:var(--fs-xs);color:var(--color-text-muted);',
  'margin:var(--space-3) 0 0 calc(5rem + var(--space-3))}',
  '.lat{position:relative;margin:var(--space-8) 0 0 4.75rem;height:180px}',
  '.lat svg{width:100%;height:100%;display:block;overflow:visible}',
  '.lat .grid line{stroke:var(--color-line)}',
  '.lat .l1,.lat .l2,.lat .l3{fill:none;stroke-width:2}',
  '.lat .l1,.key .l1{stroke:var(--color-text)}',
  '.lat .l2,.key .l2{stroke:var(--color-link);stroke-dasharray:6 4}',
  '.lat .l3,.key .l3{stroke:var(--color-text-muted);stroke-dasharray:2 3}',
  '.lat .yl{position:absolute;left:-4.75rem;width:4.25rem;white-space:nowrap;text-align:right;font-size:var(--fs-xs);',
  'color:var(--color-text-muted);transform:translateY(-50%)}',
  '.lat+.axis{margin-left:4.75rem}',
  '.key{display:flex;flex-wrap:wrap;gap:var(--space-2) var(--space-6);list-style:none;padding:0;',
  'margin:var(--space-4) 0 0;font-size:var(--fs-sm)}',
  '.key svg{vertical-align:middle;margin-right:var(--space-2)}.key line{stroke-width:2}',
  '.fails td{white-space:nowrap}',
  '.fails td.wrap-ok{white-space:normal;min-width:14rem}',
  '.fails tr.ex td{border-top:0;padding-top:0}',
  '.fails .act{color:var(--fail);font-weight:var(--fw-semibold)}',
  '@media (max-width:640px){.fails tr.ex td{display:block}}',
  '.deliv{margin-top:var(--space-6)}.deliv h3{margin-top:var(--space-6)}',
];

/** The dashboard's one inline style: the shared stainlex theme first, then the index's and the check page's rules. */
export const htmlDashboardStyle = [monitorThemeStyle, ...indexRules, ...checkPageRules].join('\n');

/** How a check's newest run reads in a location's cell (the approved mockup: Failing, not Failed, for a check). */
export const htmlDashboardStatusMarks: Readonly<Record<MonitorCheckStatus, IHtmlStatusMark>> = {
  [MonitorCheckStatus.passed]: { text: 'Passed', markClass: 'pass' },
  [MonitorCheckStatus.failed]: { text: 'Failing', markClass: 'fail' },
  [MonitorCheckStatus.skipped]: { text: 'Skipped', markClass: 'muted' },
  [MonitorCheckStatus.notRun]: { text: 'Not run', markClass: 'muted' },
};

/** How a delivery's status reads in "Alerts sent" (the approved mockup: Sent, Failed, Deduplicated). */
export const htmlDashboardDeliveryMarks: Readonly<Record<DeliveryStatus, IHtmlStatusMark>> = {
  [DeliveryStatus.sent]: { text: 'Sent', markClass: 'pass' },
  [DeliveryStatus.failed]: { text: 'Failed', markClass: 'fail' },
  [DeliveryStatus.notSent]: { text: 'Not sent', markClass: 'muted' },
  [DeliveryStatus.deduplicated]: { text: 'Deduplicated', markClass: 'muted' },
};

/** A location with no result for the check. */
export const htmlDashboardNoRunsMark: IHtmlStatusMark = { text: 'No runs', markClass: 'muted' };

/**
 * The redaction set the dashboard escapes with: none, since the history holds only values redacted when each run
 * was recorded (task 1210), and the dashboard reads no environment.
 */
export const htmlDashboardRedactionSet: IRedactionSet = { secrets: [] };

/** The latency line classes of the check page, one per location in order, repeating after the third. */
export const htmlDashboardLineClasses: readonly string[] = ['l1', 'l2', 'l3'];

/** The line styles the latency key names, in the order of {@link htmlDashboardLineClasses}. */
export const htmlDashboardLineNames: readonly string[] = ['solid', 'dashed', 'dotted'];

/** Every page's last line before the tail: where it came from and why it opens anywhere. */
export const htmlDashboardFooter =
  '<footer class="wrap foot"><p>Written by <code>stainlex monitor dashboard</code> from the run history. Every value ' +
  'on this page is inline, so it opens from a file, a bucket download or any static host.</p></footer>';
