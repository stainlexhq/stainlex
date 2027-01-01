import {
  createStatusId,
  DeliveryState,
  ImportedRowKind,
  type IStatusStatement,
  LeaseName,
  NoticeKind,
  NoticeSubjectKind,
  SubscriberState,
} from '@stainlex/status';

import { isPageSendingSql } from '../constants/delivery-conditions.constant.js';
import { questionsAtOnce } from '../constants/import-question-rules.constant.js';
import { ServerJob } from '../enums/server-job.enum.js';
import type { IImportQuestionParts } from '../interfaces/i-import-question-parts.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { writeQuestionNotes } from './question-notes.function.js';
import { readPage } from './read-page.function.js';

const { expired, sending, waiting } = DeliveryState;
const { askedQuestion, waitingQuestion } = ImportedRowKind;

/** @returns SQL for whether a mail that asks the person of a row of `importedRow` to confirm stands in some states. */
function toMailSql(statesSql: string): string {
  return `EXISTS (SELECT 1 FROM delivery JOIN notice ON notice.id = delivery.noticeId
    WHERE delivery.subscriberId = importedRow.externalId AND notice.kind = '${NoticeKind.confirm}' AND delivery.state ${statesSql})`;
}

/**
 * SQL for whether somebody may be asked now: they have neither confirmed nor left, and something of what they chose is on the page, or
 * the link in the mail would lead nowhere.
 */
const isAskableSql = `subscriber.state = '${SubscriberState.unconfirmed}'
    AND NOT EXISTS (SELECT 1 FROM suppression WHERE addressHash = subscriber.addressHash)
    AND (subscriber.isWholePage = 1 OR EXISTS (SELECT 1 FROM subscriberComponent JOIN component ON component.id = componentId
      WHERE subscriberId = subscriber.id AND archivedAt IS NULL))`;

/** Somebody who is to be asked. */
interface IUnaskedRow {
  subscriberId: string;
  /** The keyed hash of their address. */
  writtenHash: string;
}

/**
 * Asks the people of imported lists who have no proof whether they want status updates (F50, design part 3 §13, D259): each once,
 * and they get nothing else before they say yes.
 *
 * @remarks
 * - **It asks a few at a time.** A mail about one person goes before the news of an incident, so 25,000 at once would hold that up for
 *   an hour, and what the provider does not take within four hours expires.
 * - **It waits until mail goes out.** An import is often made before the test email. Whoever cannot be asked within seven days is
 *   forgotten, as anybody who never confirmed, and the next import has them again.
 * - **Whoever has left is not asked,** also when that came after the import: the statement that queues the mail looks again.
 * - **Whoever was asked is never asked again,** by no later import: `importedRow` keeps the hash. A mail that expired before the
 *   provider took it has asked nobody. A person who signed up by the form meanwhile has such a mail already.
 * - **The private store hears of it first,** so that a restore of a backup from before the question asks nobody a second time. While it
 *   takes no note, nobody is asked.
 */
export class ImportQuestionPartService implements ITickPart {
  readonly leaseName = LeaseName.importQuestions;

  readonly configPart = ServerJob.importQuestions;

  /** @param parts - what it works with. */
  constructor(private readonly parts: IImportQuestionParts) {}

  /**
   * Notes who has been asked, and asks the next ones.
   *
   * @throws {QuestionRecordFailedException} when the private store does not take the notes.
   */
  async run(): Promise<void> {
    const { files, pauses, sendSwitch, store } = this.parts;
    const page = await readPage(store.reader);
    if (page === null) return;
    await store.outsideWrites.write(this.toSettled());
    if (!(await sendSwitch.isOn()) || (await pauses.isPaused())) return;
    const people = await this.listUnasked(page.id);
    if (people.length === 0) return;
    if (files !== null) {
      const hashes = people.map(({ writtenHash }) => writtenHash);
      await writeQuestionNotes(files, page.id, hashes);
    }
    await store.outsideWrites.write(
      people.flatMap(({ subscriberId }) => this.toQuestion(page.id, subscriberId)),
    );
  }

  /** Keeps nothing: the log and the team have it, and the next minute tries again. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }

  /** @returns the statements that note who was asked, and forget who need not be any more: they are gone, or have confirmed. */
  private toSettled(): IStatusStatement[] {
    return [
      {
        sql: `UPDATE OR REPLACE importedRow SET kind = '${askedQuestion}', at = ?1
  WHERE kind = '${waitingQuestion}' AND ${toMailSql(`NOT IN ('${waiting}', '${sending}', '${expired}')`)}`,
        values: [this.parts.clock.now().getTime()],
      },
      {
        sql: `DELETE FROM importedRow WHERE kind = '${waitingQuestion}' AND NOT EXISTS (SELECT 1 FROM subscriber
    WHERE subscriber.id = externalId AND state = '${SubscriberState.unconfirmed}')`,
        values: [],
      },
    ];
  }

  /** @returns the next to be asked, as many as there is room for beside the mails that wait; none while the page sends nothing. */
  private listUnasked(pageId: string): Promise<IUnaskedRow[]> {
    const isUnderWaySql = toMailSql(`IN ('${waiting}', '${sending}')`);
    return this.parts.store.reader.readAll<IUnaskedRow>({
      sql: `SELECT externalId AS subscriberId, writtenHash FROM importedRow JOIN subscriber ON subscriber.id = externalId,
    (SELECT ?1 AS pageId) AS notice
  WHERE importedRow.kind = '${waitingQuestion}' AND ${isAskableSql} AND ${isPageSendingSql} AND NOT ${isUnderWaySql}
  ORDER BY at, externalId
  LIMIT max(0, ?2 - (SELECT COUNT(*) FROM importedRow WHERE kind = '${waitingQuestion}' AND ${isUnderWaySql}))`,
      values: [pageId, questionsAtOnce],
    });
  }

  /** @returns the statements that queue the mail for somebody. The seven days to confirm count from it. */
  private toQuestion(pageId: string, subscriberId: string): IStatusStatement[] {
    const noticeId = createStatusId(this.parts.random);
    const nowMs = this.parts.clock.now().getTime();
    return [
      {
        sql: `INSERT INTO notice (id, pageId, subjectKind, subjectId, kind, occasion, isByPerson, detailJson, createdAt, fannedOutAt)
  SELECT ?1, ?2, '${NoticeSubjectKind.subscriber}', id, '${NoticeKind.confirm}', ?1, 1, '{}', ?4, ?4 FROM subscriber
  WHERE id = ?3 AND ${isAskableSql}`,
        values: [noticeId, pageId, subscriberId, nowMs],
      },
      {
        sql: `INSERT INTO delivery (noticeId, subscriberId, state, dueAt)
  SELECT id, subjectId, '${waiting}', createdAt FROM notice WHERE id = ?1`,
        values: [noticeId],
      },
      {
        sql: `UPDATE subscriber SET createdAt = ?2 WHERE id = (SELECT subjectId FROM notice WHERE id = ?1)`,
        values: [noticeId, nowMs],
      },
    ];
  }
}
