import type { IClock } from '@stainlex/writer-kit';

import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { ImportDecision } from '../enums/import-decision.enum.js';
import type { ImportedRowKind } from '../enums/imported-row-kind.enum.js';
import { NothingDueException } from '../exceptions/nothing-due.exception.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { IContentWriteContext } from '../interfaces/i-content-write-context.js';
import type {
  IImportCandidate,
  IImportPlan,
  IImportSorting,
  IKeptRow,
} from '../interfaces/i-import-merge.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { resolveImportDecision } from './import-decision.function.js';
import type { ImportedRowService } from './imported-row.service.js';

const { add, keep, note, refresh } = ImportDecision;

/**
 * Lets an import run again and again (F50, design part 3 §13): it compares what it brings with what is here and with what the last
 * import wrote, by the one rule of {@link resolveImportDecision}.
 *
 * @remarks
 * A batch that changes nothing writes nothing: neither the change log nor the page's revision moves.
 */
export class ImportMergeService {
  /**
   * @param store - writes the page.
   * @param importedRows - knows what the last import wrote.
   * @param clock - the only source of now, to look before a write.
   */
  constructor(
    private readonly store: Pick<IStatusStore, 'reader' | 'contentWrites' | 'outsideWrites'>,
    private readonly importedRows: ImportedRowService,
    private readonly clock: IClock,
  ) {}

  /**
   * Decides what becomes of some rows.
   *
   * @param context - the write's reader and time.
   * @param kind - what the rows are.
   * @param candidates - the rows, a hundred or so.
   * @returns which to write, which stay, and what notes it.
   */
  async sort(
    { atMs, reader }: IContentWriteContext,
    kind: ImportedRowKind,
    candidates: readonly IImportCandidate[],
  ): Promise<IImportSorting> {
    const ids = candidates.map(({ id }) => id);
    const writtenHashes = await this.importedRows.readHashes(reader, kind, ids);
    const decided = await Promise.all(
      candidates.map(async ({ filled, id, incoming, isUnset, present }) => {
        const presentHash = present === null ? null : await this.importedRows.hash(present);
        const written = writtenHashes.get(id);
        const isUntouched = presentHash !== null && presentHash === written;
        const incomingHash = await this.importedRows.hash(
          isUntouched ? (filled ?? incoming) : incoming,
        );
        const hashes = { incoming: incomingHash, present: presentHash };
        const decision = resolveImportDecision({ isUnset, ...hashes, written });
        return { id, decision, incomingHash };
      }),
    );
    const dueRows = decided.filter(({ decision }) => [add, refresh].includes(decision));
    const sameRows = decided.filter(({ decision }) => decision === note);
    const toHashes = (rows: typeof decided): ReadonlyMap<string, string> =>
      new Map(rows.map(({ id, incomingHash }) => [id, incomingHash]));
    return {
      dueIds: new Set(dueRows.map(({ id }) => id)),
      keptIds: decided.filter(({ decision }) => decision === keep).map(({ id }) => id),
      notes: [
        ...this.importedRows.toNotes(kind, toHashes(dueRows), atMs),
        ...this.importedRows.toNotes(kind, toHashes(sameRows), atMs, false),
      ],
    };
  }

  /**
   * Notes rows that a caller writes itself, because they were never here before.
   *
   * @param kind - what the rows are.
   * @param contents - the content of each, by its id.
   * @returns the statements for the batch that writes them.
   */
  async toFirstNotes(
    kind: ImportedRowKind,
    contents: ReadonlyMap<string, string>,
  ): Promise<IStatusStatement[]> {
    const hashes = await Promise.all(
      [...contents].map(async ([id, text]) => [id, await this.importedRows.hash(text)] as const),
    );
    return this.importedRows.toNotes(kind, new Map(hashes), this.clock.now().getTime());
  }

  /**
   * Writes one batch, logged as a change of the page. It looks first, and writes only when something is due.
   *
   * @param request - for whom.
   * @param action - what the change log calls it.
   * @param plan - decides what is written, from the present state. It runs again in the write itself, since somebody may have
   *   changed something in between.
   * @returns what somebody changed here, so that it stays.
   */
  async write(
    { change, seenRevision }: IContentRequest,
    action: string,
    plan: (context: IContentWriteContext) => Promise<IImportPlan>,
  ): Promise<readonly IKeptRow[]> {
    const { contentWrites, outsideWrites, reader } = this.store;
    let latest = await plan({ reader, atMs: this.clock.now().getTime() });
    if (latest.statements.length === 0) {
      // The notes hold what the import brings, so an edit made meanwhile is still told from it.
      if (latest.notes.length > 0) await outsideWrites.write(latest.notes);
      return latest.kept;
    }
    const writing = contentWrites.write({
      seenRevision,
      change: {
        ...{ ...change, action, target: { kind: ChangeTargetKind.page, id: change.pageId } },
        writtenTexts: latest.writtenTexts,
      },
      plan: async (context) => {
        latest = await plan(context);
        const { notes, replacedTexts = [], statements, writtenTexts } = latest;
        // Somebody came first, and an empty change would move the page's revision for nothing.
        if (statements.length === 0) throw new NothingDueException();
        return { statements: [...statements, ...notes], replacedTexts, writtenTexts };
      },
    });
    await writing.catch((error: unknown) => {
      if (!(error instanceof NothingDueException)) throw error;
    });
    return latest.kept;
  }
}
