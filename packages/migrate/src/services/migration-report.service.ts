import { stainlexSiteUrl } from '@stainlex/artefacts';
import {
  DiagnosticSeverity,
  type FailOnPolicyService,
  FailOnThreshold,
  type IDiagnostic,
} from '@stainlex/diagnostics';

import { MigrationKeyStatus } from '../enums/migration-key-status.enum.js';
import type { IClassifiedKey } from '../interfaces/i-classified-key.js';
import type { IManualExportItem } from '../interfaces/i-manual-export-item.js';
import type { IMigrationFinding } from '../interfaces/i-migration-finding.js';
import type { IMigrationReport } from '../interfaces/i-migration-report.js';
import type { IMigrationReportRequest } from '../interfaces/i-migration-report-request.js';
import type { IMigrationResult } from '../interfaces/i-migration-result.js';
import type { IMigrationStatusCount } from '../interfaces/i-migration-status-count.js';
import type { IMigrationSummary } from '../interfaces/i-migration-summary.js';
import { renderImportSections } from './migration-report-import-text.js';

/** The public docs page the report points a customer to for every hosted service it lists. */
const publishingHandoverPage = `${stainlexSiteUrl}/docs/publishing-handover`;

/** The column names of a table of keys or extensions. */
const keyTableHeader: readonly string[] = ['Name', 'Status', 'Owner', 'Diagnostic', 'Read as'];

/**
 * Writes the migration report (F46, compatibility mode §6): the six sections as data, then as
 * Markdown.
 *
 * @remarks
 * - The report adds nothing the run did not find. Findings are the run's diagnostics, already
 *   ordered by the collector (severity, file, line, column, code) and already past
 *   `diagnostics.ignored`, so this service neither sorts nor suppresses; a finding that was ignored
 *   is not a finding and cannot fail the run.
 * - The command fails on any Error or Fatal, whatever `--fail-on` says: `migrate` has no threshold.
 * - Nothing here reads the clock, the environment or the file system, and every list has a fixed
 *   order, so two runs over the same inputs write the same bytes (P3). Markdown uses LF only.
 */
export class MigrationReportService {
  /**
   * @param failOnPolicyService - decides whether the findings include an Error or a Fatal.
   */
  constructor(private readonly failOnPolicyService: FailOnPolicyService) {}

  /**
   * Assembles the report.
   *
   * @param request - what was read, the classification and the final diagnostics.
   * @returns the six sections and the verdict.
   */
  build(request: IMigrationReportRequest): IMigrationReport {
    const { classification, diagnostics } = request;
    const keys = classification?.keys ?? [];
    const extensions = classification?.extensions ?? [];
    const ownersByKey = new Map(keys.map(({ key, owner }) => [key, owner]));
    const summary = this.summarise(keys, extensions);
    const hostedServices = [...keys, ...extensions].filter(
      ({ status }) => status === MigrationKeyStatus.honouredLocal,
    );
    const result = this.toResult(diagnostics, this.isReportIncomplete(request));
    return {
      inputs: request.inputs,
      editions: classification?.editions ?? null,
      summary,
      keys,
      extensions,
      findings: diagnostics.map((diagnostic) => this.toFinding(diagnostic, ownersByKey)),
      hostedServices,
      nextSteps: [
        ...this.listNextSteps(summary, hostedServices.length, result),
        ...this.listManualSteps(request.manualExportItems ?? []),
      ],
      result,
      import: request.importSummary,
    };
  }

  /**
   * Writes the report as Markdown, for people.
   *
   * @param report - the assembled report.
   * @returns the document: a title, the import's **Files** and **Outside the repository** sections
   *   (or the line saying there is nothing to migrate), the six `##` sections, then the result line
   *   and one line feed.
   */
  renderMarkdown(report: IMigrationReport): string {
    const sections = [
      '# stainlex migrate report',
      renderImportSections(report.import),
      this.renderInputs(report),
      this.renderEditions(report),
      this.renderSummary(report),
      this.renderFindings(report),
      this.renderHostedServices(report),
      this.renderNextSteps(report),
      this.renderResult(report.result),
    ];
    return `${sections.join('\n\n')}\n`;
  }

  /** Counts the keys and the extensions by status, every status listed in enum order. */
  private summarise(
    keys: readonly IClassifiedKey[],
    extensions: readonly IClassifiedKey[],
  ): IMigrationSummary {
    return {
      keyCount: keys.length,
      keyStatuses: this.countByStatus(keys),
      extensionCount: extensions.length,
      extensionStatuses: this.countByStatus(extensions),
    };
  }

  /** One count per status, in `MigrationKeyStatus` order, zeros included. */
  private countByStatus(entries: readonly IClassifiedKey[]): IMigrationStatusCount[] {
    return Object.values(MigrationKeyStatus).map((status) => ({
      status,
      count: entries.filter((entry) => entry.status === status).length,
    }));
  }

  /** Turns one diagnostic into a findings row, naming the owner of the config key it points at. */
  toFinding(
    diagnostic: IDiagnostic,
    ownersByKey: ReadonlyMap<string, string | null>,
  ): IMigrationFinding {
    const { file, line, key } = this.locate(diagnostic);
    return {
      code: diagnostic.code,
      severity: diagnostic.severity,
      file,
      line,
      key,
      owner: key === null ? null : (ownersByKey.get(key) ?? null),
      message: diagnostic.message,
      fix: diagnostic.fix,
    };
  }

  /** Where a diagnostic points: its config location, else its spec location, else nowhere. */
  private locate(diagnostic: IDiagnostic): Pick<IMigrationFinding, 'file' | 'line' | 'key'> {
    const { config, spec } = diagnostic.location;
    if (config !== null) {
      return { file: config.file, line: config.line, key: config.keyPath };
    }
    if (spec !== null) {
      return { file: spec.file, line: spec.line, key: null };
    }
    return { file: null, line: null, key: null };
  }

  /** Whether no config could be classified, unless the run only previews an import where none exists yet. */
  private isReportIncomplete(request: IMigrationReportRequest): boolean {
    return request.classification === null && !request.isPreviewWithoutConfig;
  }

  /** Counts the Errors, Fatals and Warnings, and fails on any Error or Fatal. */
  toResult(diagnostics: readonly IDiagnostic[], isReportIncomplete: boolean): IMigrationResult {
    const errorSeverities = [DiagnosticSeverity.error, DiagnosticSeverity.fatal];
    return {
      errorCount: diagnostics.filter(({ severity }) => errorSeverities.includes(severity)).length,
      warningCount: diagnostics.filter(({ severity }) => severity === DiagnosticSeverity.warning)
        .length,
      isFailing:
        isReportIncomplete ||
        this.failOnPolicyService.isFailing(diagnostics, FailOnThreshold.error),
    };
  }

  /** Lists what to run next, from what the run found. */
  private listNextSteps(
    summary: IMigrationSummary,
    hostedServiceCount: number,
    result: IMigrationResult,
  ): string[] {
    const undocumented = this.countStatus(summary, MigrationKeyStatus.undocumented);
    const notYetHonoured = this.countStatus(summary, MigrationKeyStatus.notYetHonoured);
    const steps: string[] = [];
    if (result.isFailing) {
      steps.push(
        'Resolve every Error and Fatal under Findings, then run `stainlex migrate` again.',
      );
    }
    if (undocumented > 0) {
      steps.push(
        `Settle ${undocumented} undocumented key(s) or extension(s): compare the stainlex output with the last build, then suppress each with a reason in \`diagnostics.ignored\`.`,
      );
    }
    if (notYetHonoured > 0) {
      steps.push(
        `${notYetHonoured} key(s) or extension(s) wait for a feature that has not shipped yet; keep that target on its existing output until it does.`,
      );
    }
    if (hostedServiceCount > 0) {
      steps.push(
        `Replace the ${hostedServiceCount} hosted service(s) listed above; see ${publishingHandoverPage}.`,
      );
    }
    steps.push('Run `stainlex build` to generate the SDKs.');
    if (!result.isFailing) {
      steps.push(
        'Then run `stainlex adopt <repo> --frozen-at <time>` for each SDK repository; `stainlex adopt --help` lists its steps and flags.',
      );
    }
    return steps;
  }

  /** One step per export item no file can show: done by hand, never verified by the run. */
  private listManualSteps(items: readonly IManualExportItem[]): string[] {
    return items.map(({ id, description }) => `Manual, not verified: ${id}. ${description}`);
  }

  /** How many keys and extensions together have one status. */
  private countStatus(summary: IMigrationSummary, status: MigrationKeyStatus): number {
    return [...summary.keyStatuses, ...summary.extensionStatuses]
      .filter((entry) => entry.status === status)
      .reduce((total, entry) => total + entry.count, 0);
  }

  /** Section 1. */
  private renderInputs({ inputs }: IMigrationReport): string {
    if (inputs === null) {
      return '## Inputs\n\nNot available: the run stopped before it found the config. See Findings.';
    }
    const workspaceFile =
      inputs.workspaceFilePath === null ? 'none' : `\`${inputs.workspaceFilePath}\``;
    const specs =
      inputs.specPaths.length === 0
        ? 'none'
        : inputs.specPaths.map((path) => `\`${path}\``).join(', ');
    const lines = [
      `- Config: \`${inputs.configPath}\` (found by: ${inputs.discoveryRule})`,
      `- Workspace file: ${workspaceFile}`,
      `- Hosted project: ${inputs.projectName === null ? 'none' : `\`${inputs.projectName}\` (recorded, not used)`}`,
      `- Specs: ${specs}`,
      `- Transforms: ${inputs.transformCount === null ? 'unknown' : `${inputs.transformCount} configured`}`,
      `- Config hash: \`${inputs.configHash}\``,
      `- Spec hash: ${inputs.specHash === null ? 'unknown' : `\`${inputs.specHash}\``}`,
    ];
    return `## Inputs\n\n${lines.join('\n')}`;
  }

  /** Section 2. */
  private renderEditions({ editions }: IMigrationReport): string {
    if (editions === null) {
      return '## Editions\n\nNot available: the config did not load. See Findings.';
    }
    const lines = [
      `- Top-level: \`${editions.topLevel}\``,
      ...editions.byTarget.map(({ target, edition }) => `- ${target}: \`${edition}\``),
    ];
    return `## Editions\n\n${lines.join('\n')}`;
  }

  /** Section 3: the counts, then every key and every extension. */
  private renderSummary({ summary, keys, extensions }: IMigrationReport): string {
    const countRows = summary.keyStatuses.map(({ status, count }, index) => [
      status,
      String(count),
      String(summary.extensionStatuses[index]?.count ?? 0),
    ]);
    const totalRow = ['total', String(summary.keyCount), String(summary.extensionCount)];
    return [
      '## Summary',
      this.renderTable(['Status', 'Keys', 'Extensions'], [...countRows, totalRow]),
      '### Keys',
      this.renderTable(
        keyTableHeader,
        keys.map((entry) => this.toKeyRow(entry)),
      ),
      '### Extensions',
      this.renderTable(
        keyTableHeader,
        extensions.map((entry) => this.toKeyRow(entry)),
      ),
    ].join('\n\n');
  }

  /** One row of a table of keys or extensions. */
  private toKeyRow(entry: IClassifiedKey): string[] {
    return [
      `\`${entry.key}\``,
      entry.status,
      entry.owner ?? '',
      entry.diagnosticCode ?? '',
      entry.replacement === null ? '' : `\`${entry.replacement}\``,
    ];
  }

  /** Section 4. */
  private renderFindings({ findings }: IMigrationReport): string {
    const rows = findings.map((finding) => [
      finding.severity,
      `\`${finding.code}\``,
      this.renderLocation(finding),
      finding.key === null ? '' : `\`${finding.key}\``,
      finding.owner ?? '',
      finding.message,
      finding.fix ?? '',
    ]);
    const header = ['Severity', 'Code', 'Location', 'Key', 'Owner', 'Message', 'Fix'];
    return `## Findings\n\n${this.renderTable(header, rows)}`;
  }

  /** `file:line`, the file alone when there is no line, and nothing when there is no file. */
  renderLocation({ file, line }: IMigrationFinding): string {
    if (file === null) {
      return '';
    }
    return line === null ? file : `${file}:${line}`;
  }

  /** Section 5. */
  private renderHostedServices({ hostedServices }: IMigrationReport): string {
    const rows = hostedServices.map((entry) => [
      `\`${entry.key}\``,
      entry.owner ?? '',
      entry.diagnosticCode ?? '',
    ]);
    const intro = `Each of these is tied to a hosted service and is read with a local meaning. The replacement for every hosted service is on ${publishingHandoverPage}.`;
    const table = this.renderTable(['Name', 'Owner', 'Diagnostic'], rows);
    return `## Hosted services to replace\n\n${intro}\n\n${table}`;
  }

  /** Section 6. */
  private renderNextSteps({ nextSteps }: IMigrationReport): string {
    return `## Next steps\n\n${nextSteps.map((step, index) => `${index + 1}. ${step}`).join('\n')}`;
  }

  /** The closing line: `Result: PASSED`, `PASSED with warnings` or `FAILED`, with the counts. */
  renderResult(result: IMigrationResult): string {
    const { errorCount, warningCount } = result;
    let verdict = 'PASSED';
    if (result.isFailing) {
      verdict = 'FAILED';
    } else if (warningCount > 0) {
      verdict = 'PASSED with warnings';
    }
    const errors = `${errorCount} ${errorCount === 1 ? 'error' : 'errors'}`;
    const warnings = `${warningCount} ${warningCount === 1 ? 'warning' : 'warnings'}`;
    return `Result: ${verdict} (${errors}, ${warnings})`;
  }

  /** A Markdown table, or `None.` when there are no rows. Cells are escaped so a `|` cannot split one. */
  renderTable(header: readonly string[], rows: ReadonlyArray<readonly string[]>): string {
    if (rows.length === 0) {
      return 'None.';
    }
    const toLine = (cells: readonly string[]): string =>
      `| ${cells.map((cell) => cell.replaceAll('|', '\\|').replaceAll('\n', ' ')).join(' | ')} |`;
    return [toLine(header), toLine(header.map(() => '---')), ...rows.map(toLine)].join('\n');
  }
}
