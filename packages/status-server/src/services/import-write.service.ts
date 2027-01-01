import { type ILease, LeaseName } from '@stainlex/status';

import { tickTimes } from '../constants/tick-times.constant.js';
import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import { ImportStep } from '../enums/import-step.enum.js';
import type { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import { ImportNotReadException } from '../exceptions/import-not-read.exception.js';
import { ImportQuestionOpenException } from '../exceptions/import-question-open.exception.js';
import { ImportRefusedException } from '../exceptions/import-refused.exception.js';
import { ImportUnderWayException } from '../exceptions/import-under-way.exception.js';
import type { IImportItem } from '../interfaces/i-import-item.js';
import type {
  IImportResult,
  IImportWriteParts,
  IImportWritingNote,
} from '../interfaces/i-import-run.js';
import type { IImportProblem, IImportTarget } from '../interfaces/i-import-writing.js';
import { readImportSource, toImportSourceNote } from './import-source.function.js';

/** What brings one kind of thing over. */
interface IStepWriter {
  /** Writes it. @returns what somebody has to look at. */
  write: (target: IImportTarget) => Promise<readonly IImportProblem[]>;
}

/** One import while it is written. */
interface IWritingRun {
  importId: string;
  /** The id of the page at its service. */
  sourcePageId: string;
  /** What the preview said, and when it all began. */
  note: Omit<IImportWritingNote, 'signAtMs' | 'step'>;
  /** Whether the incidents were here before it was stopped: then nothing waits for them any more. */
  hasIncidents: boolean;
  /** The lease that is held over all of it. */
  lease: ILease;
  /** Stops it between two steps. */
  signal: AbortSignal;
}

/** The row that an import begins with. */
type ImportStart = IImportItem<ImportItemKind.import>;

/** What is known of a run before its first step. */
type WritingStart = Pick<IWritingRun, 'hasIncidents' | 'note' | 'sourcePageId'>;

/** The steps after which the page may be published: what is open is on it by then. */
const publishedSteps: readonly ImportStep[] = [ImportStep.templates, ImportStep.subscribers];

/**
 * Writes an import from its first row to its last (F50, design part 3 §13, task 1808).
 *
 * @remarks
 * - **One lease is held and renewed over all of it,** so nobody else imports meanwhile.
 * - **The page is not published before the incidents are here** (`isPublishingHeld`): it would be green during an outage.
 * - **A stop at any moment is made good by writing again.** Every step finds out by itself what is here. What the preview said is
 *   noted before the first row, since afterwards it would count what is here already.
 */
export class ImportWriteService {
  /** @param parts - what it works with. */
  constructor(private readonly parts: IImportWriteParts) {}

  /**
   * Writes everything, and leaves only the report of it.
   *
   * @param importId - the import, read to its end.
   * @param choice - the answer to the one question; `null` for the one that was given before, or none.
   * @param signal - stops it between two steps.
   * @returns what it did; `null` after a stop.
   * @throws {ImportNotReadException} when not everything is read, or the import is forgotten.
   * @throws {ImportQuestionOpenException} when the one question has no answer. Nothing was written.
   * @throws {ImportRefusedException} when only some people may read the page. Nothing was written.
   * @throws {ImportUnderWayException} when another import runs.
   */
  async write(
    importId: string,
    choice: OldSubscriberChoice | null,
    signal: AbortSignal,
  ): Promise<IImportResult | null> {
    const { leases } = this.parts.store;
    const lease = await leases.take(LeaseName.import);
    if (lease === null) throw new ImportUnderWayException();
    // One batch can take longer than a lease. If a renewal fails, the next batch finds out.
    const renewal = setInterval(
      () => void leases.renew(lease).catch(() => false),
      tickTimes.leaseRenewalMs,
    );
    try {
      // Before the answer is kept: one about people who are not all read yet is about nobody.
      const start = await this.requireRead(importId);
      if (choice !== null) await this.parts.choices.save(importId, choice);
      return await this.writeAll({
        importId,
        lease,
        signal,
        ...(await this.prepare(importId, start)),
      });
    } finally {
      clearInterval(renewal);
      await leases.giveUp(lease);
    }
  }

  /** @returns the row of the import; throws when it is forgotten, or something of its account is still to be read. */
  private async requireRead(importId: string): Promise<ImportStart> {
    const [start] = await this.parts.staging.list(importId, ImportItemKind.import, '', 1);
    if (start === undefined) throw new ImportNotReadException(null);
    if (start.state !== ImportItemState.read) {
      throw new ImportNotReadException(readImportSource(start.document));
    }
    return start;
  }

  /** Finds what an earlier try has noted, or begins, unless the import may not be written. */
  private async prepare(importId: string, start: ImportStart): Promise<WritingStart> {
    const { staging } = this.parts;
    const sourcePageId = start.externalId;
    const begun = await staging.find(importId, ImportItemKind.writing, sourcePageId);
    if (begun === null) {
      const note = await this.createNote(importId, start);
      return { sourcePageId, hasIncidents: false, note };
    }
    const note = { ...toStoppedFacts(begun.document), report: begun.document.report };
    return { sourcePageId, note, hasIncidents: begun.state === ImportItemState.read };
  }

  /**
   * Notes what the preview says and what was here before the first row, since afterwards nobody could tell. After a stop everything can
   * be read afresh: then what was here, and when it began and stopped, is what the stopped import has noted.
   */
  private async createNote(
    importId: string,
    { document, externalId: sourcePageId }: ImportStart,
  ): Promise<IWritingRun['note']> {
    const { changes, choices, clock, previews, staging } = this.parts;
    const report = await previews.createReport(importId);
    const source = readImportSource(document);
    if (report === null) throw new ImportNotReadException(source);
    if (report.obstacle !== null) throw new ImportRefusedException(report.obstacle);
    if (report.question !== null && (await choices.find(importId)) === null) {
      throw new ImportQuestionOpenException(source, report.question.count);
    }
    const stopped = await staging.findNewest(ImportItemKind.writing, sourcePageId);
    if (stopped !== null) return { ...toStoppedFacts(stopped.document), report };
    return {
      ...{ report, knownRows: await changes.listKnownRows() },
      ...{ beganAtMs: clock.now().getTime(), stoppedAtMs: null },
    };
  }

  private async writeAll(run: IWritingRun): Promise<IImportResult | null> {
    const { importId } = run;
    const { pages, subscribers } = this.parts.writers;
    if (!(await this.begin(run, ImportStep.page))) return null;
    const { pageId, problems } = await pages.write(importId);
    const all = [...problems];
    const beforeBatch = (): Promise<void> => this.assertLeaseHeld(run);
    for (const [step, writer] of this.listSteps()) {
      if (!(await this.begin(run, step))) return null;
      all.push(...(await writer.write({ importId, pageId, beforeBatch })));
    }
    if (!(await this.begin(run, ImportStep.subscribers))) return null;
    // What becomes of whom stands in the report: the preview counts by the same rules.
    await subscribers.write(importId, run.lease);
    return this.complete(run, all);
  }

  /** @returns what comes between the page and the people, in its order. */
  private listSteps(): ReadonlyArray<readonly [ImportStep, IStepWriter]> {
    const { components, downtimes, incidents, templates, uptimes } = this.parts.writers;
    return [
      [ImportStep.components, components],
      [ImportStep.uptime, uptimes],
      [ImportStep.downtime, downtimes],
      [ImportStep.incidents, incidents],
      [ImportStep.templates, templates],
    ];
  }

  /** Notes which step comes, and makes sure of the lease. @returns `false` after a stop. */
  private async begin(run: IWritingRun, step: ImportStep): Promise<boolean> {
    const { hasIncidents, importId, signal, sourcePageId } = run;
    if (signal.aborted) return false;
    await this.assertLeaseHeld(run);
    const { clock, staging } = this.parts;
    // Its incidents are here from this step on.
    const isOnlyOne = step === ImportStep.templates;
    if (isOnlyOne) await this.addLeftovers(run);
    const isPublished = hasIncidents || publishedSteps.includes(step);
    const item: IImportItem<ImportItemKind.writing> = {
      ...{ kind: ImportItemKind.writing, externalId: sourcePageId },
      state: isPublished ? ImportItemState.read : ImportItemState.waiting,
      document: { ...run.note, step, signAtMs: clock.now().getTime() },
    };
    await (isOnlyOne ? staging.endOthers(importId, item) : staging.save(importId, [item]));
    return true;
  }

  /**
   * Adds what the imports have left that are about to end. Only now is it known: one may have stopped after this one began. What the
   * note has already is of imports that are gone, since both are written at once.
   */
  private async addLeftovers(run: IWritingRun): Promise<void> {
    const found = await this.parts.leftovers.describe(run.importId, run.sourcePageId);
    if (found.length === 0) return;
    run.note = { ...run.note, leftBehind: [...(run.note.leftBehind ?? []), ...found] };
  }

  /** @throws {ImportUnderWayException} when somebody else has the lease by now. */
  private async assertLeaseHeld({ lease }: IWritingRun): Promise<void> {
    if (!(await this.parts.store.leases.renew(lease))) throw new ImportUnderWayException();
  }

  private async complete(
    { importId, note, sourcePageId }: IWritingRun,
    problems: readonly IImportProblem[],
  ): Promise<IImportResult> {
    const { changes, staging } = this.parts;
    const others = await staging.list(importId, ImportItemKind.otherPage, '', 1_000);
    const result = {
      ...toImportSourceNote(readImportSource(note.report)),
      ...{ pageName: note.report.pageName },
      problems: [...(note.leftBehind ?? []), ...problems],
      ...(await changes.describe(importId, note.report, note)),
      otherPages: others.map(({ document }) => document),
    };
    await staging.complete(importId, sourcePageId, result);
    return result;
  }
}

/** @returns what an import that was stopped hands on to whatever goes on with it. */
function toStoppedFacts({
  beganAtMs,
  knownRows,
  leftBehind,
  signAtMs,
  stoppedAtMs,
}: IImportWritingNote): Omit<WritingStart['note'], 'report'> {
  return {
    ...{ beganAtMs, knownRows, stoppedAtMs: stoppedAtMs ?? signAtMs },
    ...(leftBehind === undefined ? {} : { leftBehind }),
  };
}
