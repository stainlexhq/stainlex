import {
  type IBackupStore,
  type IStatusStatement,
  type IStatusStore,
  toSubscriberDeletion,
} from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import { leaveRecordRules } from '../constants/leave-record-rules.constant.js';
import { LeaveRecordFailedException } from '../exceptions/leave-record-failed.exception.js';
import type { ILeaveNote } from '../interfaces/i-leave-note.js';
import { describeFailure } from './describe-failure.function.js';
import { toLeaveNote, toLeaveNoteKey, toLeaveNotePrefix } from './leave-note-name.function.js';
import { writeNoteFile } from './note-file.function.js';
import { readPage } from './read-page.function.js';
import {
  readQuestionNotes,
  toNoQuestionsLeft,
  toQuestionsAsked,
} from './question-notes.function.js';

/** Lets the emails go on after a restore. */
const mailRelease: IStatusStatement = {
  sql: 'UPDATE publication SET leavesMissingSince = NULL WHERE leavesMissingSince IS NOT NULL',
  values: [],
};

/** How the page stands after a restore. */
interface IMailHoldRow {
  /** Since when who left after the backup may be missing. */
  leavesMissingSince: number;
  /** When it was restored; `null` once an owner has looked. */
  restoredAt: number | null;
}

/**
 * Keeps a note of everybody who left in the private store, beside the backups, and takes them out of a database that is older
 * than their leaving (F50, design part 3 §16.2).
 *
 * @remarks
 * - **Leaving waits for nothing.** `suppression.recordedAt` is empty until the store has the note. It is written right after the
 *   answer to whoever left, and the tick writes what the store did not take then.
 * - **A note is for ever,** as the hash in the database is: nobody knows how old the backup is that somebody restores.
 * - **Every start of a server reads the notes once,** since an old copy may have been put in place by hand. Only after
 *   `status restore` does the mail wait for it (`publication.leavesMissingSince`): in an outage it must not wait for a store.
 * - **The mail waits until the notes were read after an owner's press,** and every run reads them until then: the lost server may
 *   still run somewhere and take leaves. Without a private store nobody can know, so there the press alone is enough.
 * - **A store that has none of the notes the backup knows of is another store,** and reading it counts for nothing.
 * - **Whoever signed up again on purpose stays.** They confirmed after the time in the note. The database puts the two times in
 *   their order even when its clock was set back.
 * - **Whoever an import brought from a service that gives no day of a yes goes, whatever the time in their proof:** that is the day of
 *   the reading, which can come after they left here.
 * - **After `status restore` it reads at the same time who was asked to confirm after an import,** and nobody is asked twice. An
 *   ordinary start does not: a server that stopped right after such a note has asked nobody. Without a private store nobody who
 *   waited in the backup is asked.
 *
 * A note has the keyed hash alone, and no message has even that.
 */
export class LeaveRecordService {
  private isRead = false;

  /** The last writing that was begun: one waits for the other, so that no note is written twice at once. */
  private writing: Promise<void> = Promise.resolve();

  /**
   * @param store - the store of the open status database.
   * @param files - the private store; `null` while `backupTo` is empty.
   * @param clock - the only source of now.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly files: IBackupStore | null,
    private readonly clock: IClock,
  ) {}

  /**
   * Does what a tick does: reads the notes if this server has not yet, or if the mail waits for them, and writes those that wait.
   *
   * @throws {LeaveRecordFailedException} when the private store cannot be read, is another one, or does not take a note.
   */
  async run(): Promise<void> {
    const [hold = null] = await this.store.reader.readAll<IMailHoldRow>({
      sql: 'SELECT leavesMissingSince, restoredAt FROM publication WHERE leavesMissingSince IS NOT NULL',
      values: [],
    });
    if (!this.isRead || hold !== null) await this.takeOutLeavers(hold);
    this.isRead = true;
    await this.recordWaiting();
  }

  /**
   * Writes the notes that the private store does not have yet.
   *
   * @throws {LeaveRecordFailedException} when it does not take one.
   */
  recordWaiting(): Promise<void> {
    const writing = this.writing.catch(() => undefined).then(() => this.writeWaiting());
    this.writing = writing;
    return writing;
  }

  /**
   * Takes everybody out of the database who left after it was copied.
   *
   * @param hold - why the mail waits, as it was before the notes are read: a press in between counts the next time.
   */
  private async takeOutLeavers(hold: IMailHoldRow | null): Promise<void> {
    const { files, store } = this;
    const page = await readPage(store.reader);
    if (page === null) return;
    const release = hold !== null && hold.restoredAt === null ? [mailRelease] : [];
    const nowMs = this.clock.now().getTime();
    if (files === null) {
      const closing = release.length === 0 ? [] : [toNoQuestionsLeft(nowMs)];
      await store.outsideWrites.write([...closing, ...release]);
      return;
    }
    const notes = await this.readNotes(files, page.id);
    if (hold !== null) await this.assertSameStore(notes, hold);
    const askedHashes =
      hold === null ? [] : await readQuestionNotes(files, page.id).catch(refuseToGoOn);
    await store.outsideWrites.write([
      ...toTakeOut(notes, nowMs),
      ...toQuestionsAsked(askedHashes, nowMs),
      ...release,
    ]);
  }

  /**
   * Refuses a store that has none of the notes that were written before the restore.
   *
   * @param notes - every note of the store.
   * @param hold - since when the mail waits. What was noted later went to this very store.
   */
  private async assertSameStore(
    notes: readonly ILeaveNote[],
    { leavesMissingSince }: IMailHoldRow,
  ): Promise<void> {
    const recorded = await this.store.reader.readAll<Pick<ILeaveNote, 'addressHash'>>({
      sql: 'SELECT addressHash FROM suppression WHERE recordedAt < ?1',
      values: [leavesMissingSince],
    });
    const noted = new Set(notes.map(({ addressHash }) => addressHash));
    if (recorded.length === 0 || recorded.some(({ addressHash }) => noted.has(addressHash))) return;
    throw new LeaveRecordFailedException(
      'The store in backupTo has no note of anybody who left the emails, and the backup knows of some. No email goes to subscribers until backupTo names the store that the backup came from.',
      'If that store is gone, take backupTo out of status.yml until the emails go on: whoever left after the backup then gets them again.',
    );
  }

  private async readNotes(files: IBackupStore, pageId: string): Promise<ILeaveNote[]> {
    const listed = await files.list(toLeaveNotePrefix(pageId)).catch(refuseToGoOn);
    return listed.map(({ key }) => toLeaveNote(pageId, key)).filter((note) => note !== null);
  }

  private async writeWaiting(): Promise<void> {
    const { files, store } = this;
    const page = files === null ? null : await readPage(store.reader);
    if (files === null || page === null) return;
    const { atOnce, perRun } = leaveRecordRules;
    for (let count = 0; count < perRun; count += atOnce) {
      const notes = await store.reader.readAll<ILeaveNote>({
        sql: 'SELECT addressHash, at, reason FROM suppression WHERE recordedAt IS NULL ORDER BY at LIMIT ?1',
        values: [atOnce],
      });
      if (notes.length === 0) return;
      await Promise.all(notes.map((note) => writeNote(files, page.id, note)));
      await store.outsideWrites.write(
        notes.map(({ addressHash, at }) => ({
          // They may have come back and left again meanwhile.
          sql: 'UPDATE suppression SET recordedAt = ?1 WHERE addressHash = ?2 AND at = ?3',
          values: [this.clock.now().getTime(), addressHash, at],
        })),
      );
    }
  }
}

/** Says that the notes cannot be read, and what waits for them. */
function refuseToGoOn(error: unknown): never {
  throw new LeaveRecordFailedException(
    'The store of the backups does not say who left the emails. No email goes to subscribers after a restore until it does.',
    describeFailure(error),
  );
}

/** Writes one note. The store's own message can have the key in it, so the hash is taken out. */
async function writeNote(files: IBackupStore, pageId: string, note: ILeaveNote): Promise<void> {
  try {
    await writeNoteFile(files, toLeaveNoteKey(pageId, note), leaveRecordRules.text);
  } catch (error) {
    throw new LeaveRecordFailedException(
      'The store of the backups did not take the note that somebody left the emails. They get none, and the server tries again every minute.',
      describeFailure(error).replaceAll(note.addressHash, '…'),
    );
  }
}

/**
 * Makes the statements that bring the database up to the notes, for one batch: nobody may be left out of a message meanwhile who
 * has come back.
 *
 * @param notes - every note of the private store.
 * @param nowMs - now.
 * @returns the statements. A hash that has no note there counts as not written yet, as after a change of `backupTo`.
 */
function toTakeOut(notes: readonly ILeaveNote[], nowMs: number): IStatusStatement[] {
  const pieces: Array<readonly ILeaveNote[]> = [];
  for (let start = 0; start < notes.length; start += leaveRecordRules.perStatement) {
    pieces.push(notes.slice(start, start + leaveRecordRules.perStatement));
  }
  return [
    { sql: 'UPDATE suppression SET recordedAt = NULL WHERE recordedAt IS NOT NULL', values: [] },
    ...pieces.map((piece) => ({
      sql: `INSERT INTO suppression (addressHash, at, reason, recordedAt)
  SELECT value ->> 'addressHash', value ->> 'at', value ->> 'reason', ?2 FROM json_each(?1) WHERE true
  ON CONFLICT (addressHash) DO UPDATE SET at = excluded.at, reason = excluded.reason, recordedAt = excluded.recordedAt
  WHERE excluded.at >= suppression.at`,
      values: [JSON.stringify(piece), nowMs],
    })),
    ...toSubscriberDeletion({
      sql: `SELECT subscriber.id FROM subscriber JOIN suppression ON suppression.addressHash = subscriber.addressHash
  WHERE COALESCE(confirmedAt, createdAt) <= suppression.at OR consentJson ->> 'importSource' IS NOT NULL`,
      values: [],
    }),
    {
      sql: `DELETE FROM suppression WHERE addressHash IN (SELECT subscriber.addressHash
  FROM subscriber JOIN suppression AS note ON note.addressHash = subscriber.addressHash WHERE confirmedAt > note.at)`,
      values: [],
    },
  ];
}
