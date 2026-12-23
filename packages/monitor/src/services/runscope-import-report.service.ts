import type { IClock } from '@stainlex/writer-kit';

import { ImportConversion } from '../enums/import-conversion.enum.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type { IImportReportContext } from '../interfaces/i-import-report-context.js';
import type { IKeptValue } from '../interfaces/i-kept-value.js';
import type { IMovedSecret } from '../interfaces/i-moved-secret.js';
import type { IRunscopeSubtestTarget } from '../interfaces/i-runscope-subtest-target.js';
import type { IRunscopeTestFidelity } from '../interfaces/i-runscope-test-fidelity.js';
import type { IWrittenMarker } from '../interfaces/i-written-marker.js';

/** The engine note the report states once (design decision U-5). */
const engineNote =
  "Scripts run in Deno behind a Runscope-compatible shim, not on Runscope's V8 3.28 engine, so their behaviour can differ.";

/** What to do about subtest targets the import lacks, in plain words (fix round 2, the coordinator's ruling). */
const subtestTargetFix =
  "These subtests run tests this import could not match, so the checks that use them cannot run yet. Import the target test, then point each `use:` at the imported check's name, or replace the stub file with the imported check and set its `name:` to the stub's name. A `use:` step finds a check by its `name:`, not by its file name. Importing the target in the same run or exporting the whole bucket (Export Now on the bucket dashboard) may link it automatically (UNCONFIRMED: it relies on the subtest's test_uuid matching the target test's id or trigger URL).";

/** The line a section prints when it has nothing to list. */
const emptySection = 'None.';

/** Orders texts by UTF-16 code units, so the order never depends on a locale. */
const compareText = (left: string, right: string): number => {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
};

/**
 * Renders `runscope-import-report.md` and counts how many steps converted unchanged (F48 task 960, appendix C.4 and
 * F.1 step 6, decision U-5).
 *
 * @remarks
 * Deterministic: the date comes from the injected clock, items are sorted by source path, and the text is LF. The
 * report names environment variables and where they are used, never a value: an import item and the context hold
 * none.
 */
export class RunscopeImportReportService {
  /**
   * @param clock - the date the report names.
   */
  constructor(private readonly clock: IClock) {}

  /**
   * Counts, per test, how many of its steps converted unchanged, with changes, or need attention.
   *
   * @param items - every import item of the import; an item outside a step (`stepIndex` null) belongs to no step
   *   and is not counted.
   * @returns one count per test, sorted by test name. A step is `manual` when any of its items is `manual`,
   *   `withChanges` when none is `manual` and any is `withChanges`, and `unchanged` when every item is `exact`
   *   (U-5: a syntactic rewrite is `exact`). A step with a `manual` item is therefore never unchanged.
   */
  countFidelity(items: readonly IImportItem[]): IRunscopeTestFidelity[] {
    const stepsByTest = new Map<string, Map<number, ImportConversion>>();
    for (const item of items) {
      if (item.stepIndex !== null) {
        const steps = stepsByTest.get(item.testName) ?? new Map<number, ImportConversion>();
        steps.set(item.stepIndex, this.worse(steps.get(item.stepIndex), item.conversion));
        stepsByTest.set(item.testName, steps);
      }
    }
    return [...stepsByTest.entries()]
      .sort(([left], [right]) => compareText(left, right))
      .map(([test, steps]) => this.toFidelity(test, [...steps.values()]));
  }

  /**
   * Renders the report.
   *
   * @param items - every import item of the import, in any order; a shared environment mapped for several tests
   *   raises the same item once per test, and the report lists it once.
   * @param fidelity - the per-test counts from {@link countFidelity}.
   * @param context - the source, the version, the secrets moved and the plain values kept.
   * @returns the Markdown text of appendix C.4, LF, ending with one newline.
   */
  toMarkdown(
    items: readonly IImportItem[],
    fidelity: readonly IRunscopeTestFidelity[],
    context: IImportReportContext,
  ): string {
    const date = this.clock.now().toISOString().slice(0, 10);
    const sorted = [...items].sort((left, right) => this.compareItems(left, right));
    const needsAttention = sorted.filter((item) => item.action !== null);
    const attentionFree = sorted.filter((item) => item.action === null);
    const lines = [
      '# Runscope import report',
      '',
      `Imported ${date} by stainlex ${context.version} from ${context.source}.`,
      '',
      ...this.renderTable(fidelity),
      '',
      ...this.renderSection(
        'Converted',
        this.renderItems(attentionFree, (item) => item.conversion === ImportConversion.exact),
      ),
      ...this.renderSection(
        'Converted with changes',
        this.renderItems(attentionFree, (item) => item.conversion === ImportConversion.withChanges),
      ),
      ...this.renderSection('Needs attention', this.renderAttention(needsAttention)),
      ...this.renderChannelSection(context.channelBlock),
      ...this.renderSection('Markers written', this.renderMarkers(context.markers)),
      ...this.renderSection('Subtest targets to import', this.renderStubs(context.subtestStubs)),
      ...this.renderSection('Secrets moved to env', this.renderSecrets(context.movedSecrets)),
      ...this.renderSection(
        'Values kept as plain text — review',
        this.renderKept(context.keptValues),
      ),
      ...this.renderSection('Engine note', [engineNote]),
    ];
    return `${lines.join('\n').trimEnd()}\n`;
  }

  /** The more serious of two conversions: `manual`, then `withChanges`, then `exact`. */
  private worse(current: ImportConversion | undefined, next: ImportConversion): ImportConversion {
    const rank = [ImportConversion.exact, ImportConversion.withChanges, ImportConversion.manual];
    return current !== undefined && rank.indexOf(current) > rank.indexOf(next) ? current : next;
  }

  /** One test's counts from the worst conversion of each of its steps. */
  private toFidelity(test: string, steps: readonly ImportConversion[]): IRunscopeTestFidelity {
    const count = (conversion: ImportConversion): number =>
      steps.filter((step) => step === conversion).length;
    return {
      test,
      steps: steps.length,
      unchanged: count(ImportConversion.exact),
      withChanges: count(ImportConversion.withChanges),
      manual: count(ImportConversion.manual),
    };
  }

  /** The per-test table: header, rule, one row per test. */
  private renderTable(fidelity: readonly IRunscopeTestFidelity[]): string[] {
    const rows = fidelity.map((row) => {
      const percent = row.steps === 0 ? 0 : (row.unchanged / row.steps) * 100;
      const cells = [
        row.test.replaceAll('|', '\\|'),
        row.steps,
        row.unchanged,
        row.withChanges,
        row.manual,
        `${percent.toFixed(1)}%`,
      ];
      return `| ${cells.join(' | ')} |`;
    });
    return [
      '| Test | Steps | Converted | With changes | Manual | Unchanged % |',
      '|---|---|---|---|---|---|',
      ...rows,
    ];
  }

  /** A section: its heading, its lines or `None.`, a blank line. */
  private renderSection(heading: string, lines: readonly string[]): string[] {
    return [`## ${heading}`, '', ...(lines.length === 0 ? [emptySection] : lines), ''];
  }

  /** One bullet per distinct item that passes the filter: `<test>` step <i>: what changed — `<mapping row>`. */
  private renderItems(
    items: readonly IImportItem[],
    isListed: (item: IImportItem) => boolean,
  ): string[] {
    const lines = items
      .filter(isListed)
      .map(
        (item) => `- ${this.locate(item)}: ${this.oneLine(item.reason)} — \`${item.sourcePath}\``,
      );
    return [...new Set(lines)];
  }

  /** One bullet per distinct item that has an action: `<source path>`: what, what to do. */
  private renderAttention(items: readonly IImportItem[]): string[] {
    const lines = items.map(
      (item) =>
        `- \`${item.sourcePath}\`${this.testSuffix(item)}: ${this.oneLine(item.reason)} ${this.oneLine(item.action ?? '')}`,
    );
    return [...new Set(lines)];
  }

  /**
   * Each `unconverted` marker written (M17 design 2 §8.6), in file and line order: where it is and the pointer it
   * stands for. Deleting a marker is how a user says it is handled.
   */
  private renderMarkers(markers: readonly IWrittenMarker[]): string[] {
    return markers.map(
      ({ path, line, sourcePath }) => `- \`${path}\` line ${line}: \`${sourcePath}\``,
    );
  }

  /**
   * The alert channels to add to the `config.yml` that already exists: it is never changed. Each check's `alerts:`
   * names its channels. Nothing is rendered when there is no block, so an import without channels reads as before.
   */
  private renderChannelSection(block: string | null): string[] {
    if (block === null) {
      return [];
    }
    return this.renderSection('Add to config.yml', [
      'config.yml already exists and was not changed. Add these channels under `channels:`; the checks list them in `alerts:`.',
      '',
      '```yaml',
      block.trimEnd(),
      '```',
    ]);
  }

  /** Each subtest target not in the import: its uuid, its bucket and the stub check written for it. */
  private renderStubs(stubs: readonly IRunscopeSubtestTarget[]): string[] {
    if (stubs.length === 0) {
      return [];
    }
    return [
      subtestTargetFix,
      '',
      ...stubs.map(
        ({ uuid, bucketKey, checkName }) =>
          `- \`${uuid}\` in bucket \`${bucketKey}\`: the stub \`${checkName}.monitor.yml\` stands in for it; a replacement keeps \`name: ${checkName}\`.`,
      ),
    ];
  }

  /** The environment variable and where it is used; never a value. */
  private renderSecrets(secrets: readonly IMovedSecret[]): string[] {
    const lines = secrets
      .map((secret) => `- \`${secret.environmentName}\` at \`${secret.sourcePath}\``)
      .sort(compareText);
    return [...new Set(lines)];
  }

  /** The variable name and where it is; never a value. */
  private renderKept(kept: readonly IKeptValue[]): string[] {
    const lines = kept
      .map((value) => `- \`${value.name}\` at \`${value.sourcePath}\``)
      .sort(compareText);
    return [...new Set(lines)];
  }

  /** `<test>` step <i>, or `import settings` for an item outside a step, such as an environment or a schedule. */
  private locate(item: IImportItem): string {
    return item.stepIndex === null
      ? 'import settings'
      : `\`${item.testName}\` step ${item.stepIndex}`;
  }

  /** ` (test <name> step <i>)` for an item inside a step, else nothing. */
  private testSuffix(item: IImportItem): string {
    return item.stepIndex === null ? '' : ` (\`${item.testName}\` step ${item.stepIndex})`;
  }

  /** Sorts by source path, then test, step and text, so equal inputs give equal bytes. */
  private compareItems(left: IImportItem, right: IImportItem): number {
    const orders = [
      compareText(left.sourcePath, right.sourcePath),
      compareText(left.testName, right.testName),
      Math.sign((left.stepIndex ?? -1) - (right.stepIndex ?? -1)),
      compareText(left.reason, right.reason),
    ];
    return orders.find((order) => order !== 0) ?? 0;
  }

  /** Folds line breaks, so one item stays one bullet. */
  private oneLine(text: string): string {
    return text.replaceAll(/\s*\r?\n\s*/g, ' ');
  }
}
