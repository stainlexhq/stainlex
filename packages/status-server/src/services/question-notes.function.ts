import { type IBackupStore, ImportedRowKind, type IStatusStatement } from '@stainlex/status';

import { questionNoteText } from '../constants/import-question-rules.constant.js';
import { leaveRecordRules } from '../constants/leave-record-rules.constant.js';
import { QuestionRecordFailedException } from '../exceptions/question-record-failed.exception.js';
import { describeFailure } from './describe-failure.function.js';
import { writeNoteFile } from './note-file.function.js';

/**
 * The notes in the private store about the people of imported lists who were asked whether they want status updates (F50, design
 * part 3 §16.2). A backup from before the question does not know of it, and nobody is asked twice.
 */

const { askedQuestion, waitingQuestion } = ImportedRowKind;

/** A keyed hash, which is all that is kept of a person. */
const hashPattern = /^[\da-f]{64}$/u;

/** @returns the start of the key of every such note. The rest is the keyed hash of the address. */
function toQuestionNotePrefix(pageId: string): string {
  return `asked/${pageId}/`;
}

/**
 * Notes who is about to be asked. Wait for it before their mails are queued: a note too many costs a question after a restore, and
 * one too few asks somebody twice.
 *
 * @param files - the private store.
 * @param pageId - the page.
 * @param addressHashes - the keyed hashes of their addresses.
 * @throws {QuestionRecordFailedException} when the store does not take one.
 */
export async function writeQuestionNotes(
  files: IBackupStore,
  pageId: string,
  addressHashes: readonly string[],
): Promise<void> {
  const { atOnce } = leaveRecordRules;
  for (let start = 0; start < addressHashes.length; start += atOnce) {
    const hashes = addressHashes.slice(start, start + atOnce);
    await Promise.all(hashes.map((hash) => writeNote(files, pageId, hash)));
  }
}

/**
 * Reads who was asked, as far as the private store knows.
 *
 * @param files - the private store.
 * @param pageId - the page.
 * @returns the keyed hashes of their addresses; rejects when the store cannot be read.
 */
export async function readQuestionNotes(files: IBackupStore, pageId: string): Promise<string[]> {
  const prefix = toQuestionNotePrefix(pageId);
  const listed = await files.list(prefix);
  return listed.map(({ key }) => key.slice(prefix.length)).filter((name) => hashPattern.test(name));
}

/**
 * Makes the statements that bring a restored database up to the notes. Somebody whom it does not know at all has a row too: the
 * team imports the same list again.
 *
 * @param addressHashes - who was asked.
 * @param nowMs - now.
 * @returns the statements.
 */
export function toQuestionsAsked(
  addressHashes: readonly string[],
  nowMs: number,
): IStatusStatement[] {
  const { perStatement } = leaveRecordRules;
  const statements: IStatusStatement[] = [];
  for (let start = 0; start < addressHashes.length; start += perStatement) {
    const values = [JSON.stringify(addressHashes.slice(start, start + perStatement)), nowMs];
    statements.push(
      {
        sql: `UPDATE OR REPLACE importedRow SET kind = '${askedQuestion}', at = ?2
  WHERE kind = '${waitingQuestion}' AND writtenHash IN (SELECT value FROM json_each(?1))`,
        values,
      },
      {
        // The id of the subscriber is lost. An export has the column, and never a whole hash.
        sql: `INSERT INTO importedRow (kind, externalId, writtenHash, at)
  SELECT '${askedQuestion}', 'note-' || substr(value, 1, 16), value, ?2 FROM json_each(?1)
  WHERE value NOT IN (SELECT writtenHash FROM importedRow WHERE kind = '${askedQuestion}') ON CONFLICT DO NOTHING`,
        values,
      },
    );
  }
  return statements;
}

/**
 * Makes the statement for a restored page without a private store: nobody can know who was asked, so nobody of those who waited in the
 * backup is.
 *
 * @param nowMs - now.
 * @returns the statement.
 */
export function toNoQuestionsLeft(nowMs: number): IStatusStatement {
  return {
    sql: `UPDATE OR REPLACE importedRow SET kind = '${askedQuestion}', at = ?1 WHERE kind = '${waitingQuestion}'`,
    values: [nowMs],
  };
}

/** Writes one note. The store's own message can have the key in it, so the hash is taken out. */
async function writeNote(files: IBackupStore, pageId: string, addressHash: string): Promise<void> {
  try {
    await writeNoteFile(files, `${toQuestionNotePrefix(pageId)}${addressHash}`, questionNoteText);
  } catch (error) {
    throw new QuestionRecordFailedException(describeFailure(error).replaceAll(addressHash, '…'));
  }
}
