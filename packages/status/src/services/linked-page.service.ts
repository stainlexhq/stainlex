import type { IRandom } from '@stainlex/writer-kit';

import { linkedPageLimits } from '../constants/linked-page-limits.constant.js';
import { ChangeRefusal } from '../enums/change-refusal.enum.js';
import { ChangeTargetKind } from '../enums/change-target-kind.enum.js';
import { NoticeSubjectKind } from '../enums/notice-subject-kind.enum.js';
import { ChangeRefusedException } from '../exceptions/change-refused.exception.js';
import { TargetMissingException } from '../exceptions/target-missing.exception.js';
import type { IChangeRecord } from '../interfaces/i-change-record.js';
import type { IContentRequest } from '../interfaces/i-content-request.js';
import type { ILinkedPage } from '../interfaces/i-linked-page.js';
import type { ILinkedPageFields } from '../interfaces/i-linked-page-fields.js';
import type { ILinkedPageRead } from '../interfaces/i-linked-page-read.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import { mergeFields, toChangeTexts } from './change-texts.function.js';
import { maximumNameLength } from './incident-check.function.js';
import { toLinkedPageAddress } from './linked-page-address.function.js';
import { toNoticeDeletion } from './notice-deletion.function.js';
import { readLinkedPageReads, readLinkedPages } from './read-linked-pages.function.js';
import { createStatusId } from './status-id.function.js';

/** What a new line is unless its maker says otherwise. */
const newLineFields: Omit<ILinkedPageFields, 'name' | 'url'> = {
  groupName: null,
  isRead: true,
  logoKey: null,
};

/** The fields a new line needs, and those it may bring. */
type LinkedPageEntry = Partial<ILinkedPageFields> & Pick<ILinkedPageFields, 'name' | 'url'>;

/**
 * Lists, adds, changes, orders and removes the lines of a page's list of other status pages (F50, hub design H3.1).
 *
 * @remarks
 * A group is a name on a line: it exists while a line has it, and stands where its first line stands. What the reads found
 * is written by the reader, outside the page's content, so nothing here touches `linkedPageRead` but to delete it with its
 * line.
 */
export class LinkedPageService {
  /**
   * @param store - reads and writes the page.
   * @param random - for the lines' ids.
   */
  constructor(
    private readonly store: IStatusStore,
    private readonly random: IRandom,
  ) {}

  /**
   * Lists the lines.
   *
   * @param pageId - the page.
   * @returns the lines in the page's order.
   */
  list(pageId: string): Promise<ILinkedPage[]> {
    return readLinkedPages(this.store.reader, pageId);
  }

  /**
   * Lists what the reads found of the lines.
   *
   * @param pageId - the page.
   * @returns a row for each line that has been tried.
   */
  listReads(pageId: string): Promise<ILinkedPageRead[]> {
    return readLinkedPageReads(this.store.reader, pageId);
  }

  /**
   * Adds lines, last in the list, in one write with one line in the change log.
   *
   * @param request - who asks.
   * @param entries - the lines, in their order. An address is brought to `https://` and its host.
   * @returns the change as logged, its texts with the addresses as they are saved; its target is the first new line. `null`
   *   for no entries: nothing is written and nothing is logged.
   * @throws {ChangeRefusedException} when a name or a group is empty or too long, an address cannot be used or is on the list or twice in
   *   these entries, or the list would pass its limit.
   */
  async add(
    request: IContentRequest,
    entries: readonly LinkedPageEntry[],
  ): Promise<IChangeRecord | null> {
    const { pageId } = request.change;
    const newEntries = entries.map((entry) => ({
      ...entry,
      url: toLinkedPageAddress(entry.url),
      id: createStatusId(this.random),
    }));
    const [firstId] = newEntries.map(({ id }) => id);
    if (firstId === undefined) return null;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'add',
        target: {
          kind: ChangeTargetKind.linkedPage,
          id: firstId,
          isNew: true,
        },
        writtenTexts: toChangeTexts({ addresses: newEntries.map(({ url }) => url) }),
      },
      plan: async ({ reader, atMs }) => {
        const present = await readLinkedPages(reader, pageId);
        if (present.length + entries.length > linkedPageLimits.maximumLines) {
          throw new ChangeRefusedException(ChangeRefusal.linkedPagesTooMany);
        }
        const lines = newEntries.map((entry) => {
          const { name, url } = entry;
          const fields = mergeFields<ILinkedPageFields>({ ...newLineFields, name, url }, entry);
          assertNamed(fields.name);
          assertGroupNamed(fields.groupName);
          return { ...fields, id: entry.id };
        });
        assertAddressesFree(lines, present, null);
        const firstPosition = Math.max(-1, ...present.map(({ position }) => position)) + 1;
        return {
          statements: [
            {
              sql: `INSERT INTO linkedPage (id, pageId, name, url, groupName, position, logoKey, isRead, createdAt, updatedAt)
  SELECT json_extract(value, '$.id'), ?1, json_extract(value, '$.name'), json_extract(value, '$.url'),
    json_extract(value, '$.groupName'), key + ?3, json_extract(value, '$.logoKey'), json_extract(value, '$.isRead'), ?4, ?4
  FROM json_each(?2)`,
              values: [pageId, JSON.stringify(lines), firstPosition, atMs],
            },
          ],
          replacedTexts: [],
        };
      },
    });
  }

  /**
   * Changes a line.
   *
   * @param request - who asks.
   * @param lineId - the line.
   * @param fields - what is to change; a field left out stays as it is. A new address drops what was read of the old one.
   * @returns the change as logged, with the old values.
   * @throws {ChangeRefusedException} when the name is empty or too long, or the address cannot be used or is on the list.
   * @throws {TargetMissingException} when the line is not there.
   */
  async change(
    request: IContentRequest,
    lineId: string,
    fields: Partial<ILinkedPageFields>,
  ): Promise<IChangeRecord> {
    const { pageId } = request.change;
    const saved =
      fields.url === undefined ? fields : { ...fields, url: toLinkedPageAddress(fields.url) };
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'change',
        target: { kind: ChangeTargetKind.linkedPage, id: lineId },
        writtenTexts: toChangeTexts(saved),
      },
      plan: async ({ reader, atMs }) => {
        const present = await readLinkedPages(reader, pageId);
        const line = requireLine(present, lineId);
        const changed = mergeFields<ILinkedPageFields>(line, saved);
        assertNamed(changed.name);
        assertGroupNamed(changed.groupName);
        const { url } = changed;
        assertAddressesFree([{ id: lineId, url }], present, lineId);
        const statements: IStatusStatement[] = [
          {
            sql: `UPDATE linkedPage SET name = ?2, url = ?3, groupName = ?4, isRead = ?5, logoKey = ?6, updatedAt = ?7
  WHERE id = ?1`,
            values: [
              lineId,
              changed.name,
              url,
              changed.groupName,
              changed.isRead ? 1 : 0,
              changed.logoKey,
              atMs,
            ],
          },
        ];
        if (url !== line.url) {
          statements.push({
            sql: 'DELETE FROM linkedPageRead WHERE linkedPageId = ?1',
            values: [lineId],
          });
        }
        return { statements, replacedTexts: toChangeTexts(line, saved) };
      },
    });
  }

  /**
   * Puts the lines in order.
   *
   * @param request - who asks.
   * @param orderedIds - the ids in their new order. A line the maker did not know of comes after them.
   * @returns the change as logged, with the old order.
   * @throws {ChangeRefusedException} when an id is not in the list any more.
   */
  order(request: IContentRequest, orderedIds: readonly string[]): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'orderLinkedPages',
        target: { kind: ChangeTargetKind.page, id: pageId },
        writtenTexts: toChangeTexts({ order: orderedIds }),
      },
      plan: async ({ reader }) => {
        const presentIds = (await readLinkedPages(reader, pageId)).map(({ id }) => id);
        const listed = new Set(presentIds);
        if (orderedIds.some((id) => !listed.has(id))) {
          throw new ChangeRefusedException(ChangeRefusal.orderOutdated);
        }
        const orderJson = JSON.stringify([...new Set([...orderedIds, ...presentIds])]);
        return {
          statements: [
            {
              sql: `UPDATE linkedPage SET position = place.key FROM json_each(?1) AS place
  WHERE linkedPage.id = place.value`,
              values: [orderJson],
            },
          ],
          replacedTexts: toChangeTexts({ order: presentIds }),
        };
      },
    });
  }

  /**
   * Gives a group another name on every line that has it. A name that another group has joins the two.
   *
   * @param request - who asks.
   * @param groupName - the name it has.
   * @param newName - the name it is to have.
   * @returns the change as logged, with the old name.
   * @throws {ChangeRefusedException} when the new name is empty or too long.
   * @throws {TargetMissingException} when no line has the group.
   */
  renameGroup(
    request: IContentRequest,
    groupName: string,
    newName: string,
  ): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'renameLinkedPageGroup',
        target: { kind: ChangeTargetKind.page, id: pageId },
        writtenTexts: toChangeTexts({ groupName: newName }),
      },
      plan: async ({ reader, atMs }) => {
        assertGroupNamed(newName);
        const present = await readLinkedPages(reader, pageId);
        if (!present.some((line) => line.groupName === groupName)) {
          throw new TargetMissingException(ChangeTargetKind.linkedPage);
        }
        return {
          statements: [
            {
              sql: 'UPDATE linkedPage SET groupName = ?3, updatedAt = ?4 WHERE pageId = ?1 AND groupName = ?2',
              values: [pageId, groupName, newName, atMs],
            },
          ],
          replacedTexts: toChangeTexts({ groupName }),
        };
      },
    });
  }

  /**
   * Removes a line with what was read of it and every notice about it.
   *
   * @param request - who asks.
   * @param lineId - the line.
   * @returns the change as logged, with the line's fields.
   * @throws {TargetMissingException} when the line is not there.
   */
  remove(request: IContentRequest, lineId: string): Promise<IChangeRecord> {
    const { pageId } = request.change;
    return this.store.contentWrites.write({
      seenRevision: request.seenRevision,
      change: {
        ...request.change,
        action: 'remove',
        target: { kind: ChangeTargetKind.linkedPage, id: lineId },
        writtenTexts: [],
      },
      plan: async ({ reader }) => {
        const { name, url, groupName, isRead, logoKey } = requireLine(
          await readLinkedPages(reader, pageId),
          lineId,
        );
        return {
          statements: [
            toNoticeDeletion(NoticeSubjectKind.linkedPage, { sql: '?1', values: [lineId] }),
            { sql: 'DELETE FROM linkedPageRead WHERE linkedPageId = ?1', values: [lineId] },
            { sql: 'DELETE FROM linkedPage WHERE id = ?1', values: [lineId] },
          ],
          replacedTexts: toChangeTexts({ name, url, groupName, isRead, logoKey }),
        };
      },
    });
  }
}

/** Refuses a name that is empty or too long. */
function assertNamed(name: string): void {
  if (name.trim() === '') throw new ChangeRefusedException(ChangeRefusal.nameMissing);
  if (name.length > maximumNameLength) throw new ChangeRefusedException(ChangeRefusal.nameTooLong);
}

/** Refuses a group name that is empty or too long: the rule of a name. A line without a group has `null`. */
function assertGroupNamed(groupName: string | null): void {
  if (groupName !== null) assertNamed(groupName);
}

/** @returns the line; throws when the list has none with the id. */
function requireLine(lines: readonly ILinkedPage[], lineId: string): ILinkedPage {
  const line = lines.find(({ id }) => id === lineId);
  if (line === undefined) throw new TargetMissingException(ChangeTargetKind.linkedPage);
  return line;
}

/**
 * Refuses an address that two lines would have.
 *
 * @param wanted - the lines to be written, with their addresses as they will be saved.
 * @param present - the lines that are there.
 * @param changingId - the line that is changed, which may keep its own address; `null` when lines are added.
 * @throws {ChangeRefusedException} when an address is on the list already, or twice in `wanted`.
 */
function assertAddressesFree(
  wanted: ReadonlyArray<Pick<ILinkedPage, 'id' | 'url'>>,
  present: readonly ILinkedPage[],
  changingId: string | null,
): void {
  const taken = new Set(present.filter(({ id }) => id !== changingId).map(({ url }) => url));
  for (const { url } of wanted) {
    if (taken.has(url)) throw new ChangeRefusedException(ChangeRefusal.linkedAddressTaken);
    taken.add(url);
  }
}
