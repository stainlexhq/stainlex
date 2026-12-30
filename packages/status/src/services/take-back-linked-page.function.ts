import { linkedPageLimits } from '../constants/linked-page-limits.constant.js';
import { NoticeSubjectKind } from '../enums/notice-subject-kind.enum.js';
import type { ILinkedPage } from '../interfaces/i-linked-page.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import { toNoticeDeletion } from './notice-deletion.function.js';
import { readLinkedPages } from './read-linked-pages.function.js';

/** The ids of a JSON list, for an `IN`. */
const listedIds = 'SELECT value FROM json_each(?1)';

/**
 * Plans what brings the list of other status pages of a restored database up to the public page (F50, hub design H5).
 *
 * @remarks
 * An address is on the list once. So a line of the backup is deleted when the page has its address on another line and does not
 * have the line any more. Any other line that the page does not have waits for an owner, as far as the list has room for it: the
 * last ones go, which the page has not shown since. What was read at an old address is forgotten: it says nothing about the new one. The state of a line
 * that comes back is unknown until the admin has read it.
 *
 * @param reader - the content write's reader.
 * @param pageId - the page.
 * @param lines - the lines of the public model.
 * @returns the statements; none when the database lacks nothing.
 */
export async function planLinkedPages(
  reader: IStatusReader,
  pageId: string,
  lines: readonly ISiteLinkedPage[],
): Promise<IStatusStatement[]> {
  const present = new Map((await readLinkedPages(reader, pageId)).map((line) => [line.id, line]));
  const wanted = lines.map(toLinkedPage);
  const lacking = wanted.filter((line) => !isSame(line, present.get(line.id)));
  if (lacking.length === 0) return [];
  const wantedIds = new Set(wanted.map(({ id }) => id));
  const wantedUrls = new Set(wanted.map(({ url }) => url));
  const vanished = [...present.values()].filter(({ id }) => !wantedIds.has(id));
  const waiting = vanished
    .filter(({ url }) => !wantedUrls.has(url))
    .slice(0, Math.max(0, linkedPageLimits.maximumLines - wanted.length));
  const replacedIds = vanished.filter((line) => !waiting.includes(line)).map(({ id }) => id);
  const movedIds = lacking
    .filter(({ id, url }) => present.has(id) && present.get(id)?.url !== url)
    .map(({ id }) => id);
  const replaced = [JSON.stringify(replacedIds)];
  return [
    toNoticeDeletion(NoticeSubjectKind.linkedPage, { sql: listedIds, values: replaced }),
    {
      sql: `DELETE FROM linkedPageRead WHERE linkedPageId IN (${listedIds})`,
      values: [JSON.stringify([...replacedIds, ...movedIds])],
    },
    { sql: `DELETE FROM linkedPage WHERE id IN (${listedIds})`, values: replaced },
    {
      // Two lines may have changed addresses with each other, and each is unique. No address looks like an id.
      sql: `UPDATE linkedPage SET url = id WHERE id IN (${listedIds})`,
      values: [JSON.stringify(movedIds)],
    },
    toUpsert(pageId, lacking),
  ];
}

/** @returns a line of the page as the database has it. */
function toLinkedPage(line: ISiteLinkedPage): ILinkedPage {
  return {
    ...{ id: line.id, name: line.name, url: line.url, groupName: line.groupName },
    ...{ position: line.position, logoKey: line.logoKey, isRead: line.state !== null },
    ...{ createdAt: line.createdAtMs, updatedAt: line.updatedAtMs },
  };
}

/** @returns whether the database has a line just as the page does. */
function isSame(wanted: ILinkedPage, present: ILinkedPage | undefined): boolean {
  const names = Object.keys(wanted) as Array<keyof ILinkedPage>;
  return present !== undefined && names.every((name) => wanted[name] === present[name]);
}

function toUpsert(pageId: string, lines: readonly ILinkedPage[]): IStatusStatement {
  return {
    sql: `INSERT INTO linkedPage (id, pageId, name, url, groupName, position, logoKey, isRead, createdAt, updatedAt)
  SELECT json_extract(value, '$.id'), ?1, json_extract(value, '$.name'), json_extract(value, '$.url'),
    json_extract(value, '$.groupName'), json_extract(value, '$.position'), json_extract(value, '$.logoKey'),
    json_extract(value, '$.isRead'), json_extract(value, '$.createdAt'), json_extract(value, '$.updatedAt')
  FROM json_each(?2) WHERE true
  ON CONFLICT (id) DO UPDATE SET name = excluded.name, url = excluded.url, groupName = excluded.groupName,
    position = excluded.position, logoKey = excluded.logoKey, isRead = excluded.isRead,
    createdAt = excluded.createdAt, updatedAt = excluded.updatedAt`,
    values: [pageId, JSON.stringify(lines)],
  };
}
