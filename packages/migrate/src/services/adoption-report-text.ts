import type { IAcceptedDriftGroup } from '../interfaces/i-accepted-drift-group.js';
import type { IAdoptionReport } from '../interfaces/i-adoption-report.js';
import { renderAcceptedGroups } from './accepted-drift-text.js';
import type { MigrationReportService } from './migration-report.service.js';

/** The note a section carries when its step did not run. */
const notRun = 'Not run: an earlier step stopped the run. See Findings.';

/**
 * Writes the adoption report as Markdown: a title, one `##` section per part, then the result
 * line.
 *
 * @param report - the assembled report.
 * @param tables - writes the tables, the findings location and the result line, as `migrate` does.
 * @returns the document, ending in one line feed.
 */
export function renderAdoptionReport(
  report: IAdoptionReport,
  tables: MigrationReportService,
): string {
  const sections = [
    '# stainlex adopt report',
    renderLayout(report),
    renderPreconditions(report, tables),
    renderPinning(report, tables),
    renderDrift(report, tables),
    renderInvariant(report),
    renderReleaseState(report, tables),
    renderHostedServices(report, tables),
    renderFindings(report, tables),
    tables.renderResult(report.result),
  ];
  return `${sections.join('\n\n')}\n`;
}

/** Section 1: the variant. */
function renderLayout({ layout }: IAdoptionReport): string {
  if (layout === null) {
    return `## Layout\n\n${notRun}`;
  }
  const lines = [
    `- Variant: \`${layout.variant}\``,
    `- Integrated branch: \`${layout.integratedBranch}\``,
  ];
  if (layout.stlcCrossCheckLine !== null) {
    lines.push(`- ${layout.stlcCrossCheckLine}`);
  }
  return `## Layout\n\n${lines.join('\n')}`;
}

/** Section 2: the four preconditions, then the steps to verify by hand. */
function renderPreconditions(report: IAdoptionReport, tables: MigrationReportService): string {
  const rows = report.preconditions.map(({ number, name, outcome, detail }) => [
    String(number),
    name,
    outcome,
    detail ?? '',
  ]);
  const table = tables.renderTable(['#', 'Precondition', 'Outcome', 'Detail'], rows);
  const manual = report.manualSteps.map((step) => `- Manual, not verified: ${step}`);
  return ['## Preconditions', table, ...(manual.length === 0 ? [] : [manual.join('\n')])].join(
    '\n\n',
  );
}

/** Section 3: the pinning ladder's trace. */
function renderPinning({ pinning }: IAdoptionReport, tables: MigrationReportService): string {
  if (pinning === null) {
    return `## Input pinning\n\n${notRun}`;
  }
  const rows = pinning.rungs.map(({ rung, outcome, detail }) => [String(rung), outcome, detail]);
  const verdict = pinning.isPinned ? 'Pinned.' : 'Not pinned.';
  return `## Input pinning\n\n${verdict}\n\n${tables.renderTable(['Rung', 'Outcome', 'Detail'], rows)}`;
}

/** Section 4: hunks and files by class, the public items that block, then the accepted ones by kind. */
function renderDrift({ drift }: IAdoptionReport, tables: MigrationReportService): string {
  if (drift === null) {
    return `## Drift\n\n${notRun}`;
  }
  const rows = drift.classes.map(({ driftClass, fileCount, hunkCount }) => [
    driftClass,
    String(fileCount),
    String(hunkCount),
  ]);
  const verdict = drift.hasPublicDrift
    ? 'The drift touches the public surface, which blocks adoption.'
    : describeAdoptableDrift(drift.acceptedItems);
  const items =
    drift.publicItems.length === 0
      ? 'No public items.'
      : drift.publicItems.map((item) => `- ${item}`).join('\n');
  return [
    '## Drift',
    verdict,
    tables.renderTable(['Class', 'Files', 'Hunks'], rows),
    '### Public items',
    items,
    ...(drift.acceptedItems.length === 0
      ? []
      : ['### Accepted differences', renderAcceptedGroups(drift.acceptedItems, null)]),
  ].join('\n\n');
}

/** The verdict on a drift that does not block adoption. */
function describeAdoptableDrift(acceptedItems: readonly IAcceptedDriftGroup[]): string {
  return acceptedItems.length === 0
    ? 'The drift does not touch the public surface.'
    : 'The drift touches the public surface only in ways that are accepted, listed below.';
}

/** Section 5: whether the custom code is unchanged. */
function renderInvariant({ invariant }: IAdoptionReport): string {
  if (invariant === null) {
    return `## Invariant\n\n${notRun}`;
  }
  const lines = [
    `- Held: ${invariant.isHeld ? 'yes' : 'no'}`,
    `- Paths where the integrated branch moved by more or less than the drift: ${listPaths(invariant.driftMismatchPaths)}`,
    `- Paths where custom code changed: ${listPaths(invariant.customCodeChangedPaths)}`,
    `- Exempt hunks: ${String(invariant.exemptHunkCount)}`,
    `- Absorbed hunks: ${String(invariant.absorbedHunkCount)}`,
  ];
  return `## Invariant\n\n${lines.join('\n')}`;
}

/** `none`, or the paths in code spans, comma-separated. */
function listPaths(paths: readonly string[]): string {
  return paths.length === 0 ? 'none' : paths.map((path) => `\`${path}\``).join(', ');
}

/** Section 6: the version and the open release PRs. */
function renderReleaseState(
  { releaseState }: IAdoptionReport,
  tables: MigrationReportService,
): string {
  if (releaseState === null) {
    return `## Release state\n\n${notRun}`;
  }
  const lines = [
    `- Version: ${releaseState.version === null ? 'none' : `\`${releaseState.version}\``}`,
    `- Release config: ${releaseState.hasConfig ? 'present' : 'none'}`,
  ];
  const rows = releaseState.openPullRequests.map(({ id, title, isStale }) => [
    id,
    title,
    isStale ? 'older than 60 days' : '',
  ]);
  return `## Release state\n\n${lines.join('\n')}\n\n${tables.renderTable(['PR', 'Title', 'Note'], rows)}`;
}

/** Section 7: H1 to H12. */
function renderHostedServices(report: IAdoptionReport, tables: MigrationReportService): string {
  const rows = report.hostedServices.map(({ id, name, status, detail }) => [
    id,
    name,
    status,
    detail,
  ]);
  return `## Hosted services\n\n${tables.renderTable(['#', 'Hosted piece', 'Status', 'Detail'], rows)}`;
}

/** Section 8: one row per diagnostic. */
function renderFindings({ findings }: IAdoptionReport, tables: MigrationReportService): string {
  const rows = findings.map((finding) => [
    finding.severity,
    `\`${finding.code}\``,
    tables.renderLocation(finding),
    finding.message,
    finding.fix ?? '',
  ]);
  return `## Findings\n\n${tables.renderTable(['Severity', 'Code', 'Location', 'Message', 'Fix'], rows)}`;
}
