import type { IStatusReader, IStatusStatement } from '@stainlex/status';

import { SubscriberSortField } from '../enums/subscriber-sort-field.enum.js';
import type { IFoundSubscriber } from '../interfaces/i-found-subscriber.js';
import type {
  IListedSubscriber,
  INewestSubscribers,
  ISubscriberCount,
  ISubscriberFilter,
  ISubscriberListPart,
  ISubscriberListQuery,
  ISubscriberPlace,
  ISubscriberSort,
} from '../interfaces/i-listed-subscriber.js';
import { toSubscriberAddress } from './subscriber-address.function.js';

/** A subscriber as the database has them. */
interface IListedSubscriberRow extends Omit<IListedSubscriber, 'componentIds' | 'isWholePage'> {
  isWholePage: 0 | 1;
  /** The ids of the components they chose, as the text of a JSON array. */
  componentIdsJson: string;
}

/** What tells which rows of a list are wanted, beside {@link isWantedSql}, and in which order: its values are numbered from `?6`. */
interface IRowChoice {
  /** The end of the statement, from the `WHERE` on. */
  sql: string;
  /** Its values. */
  values: IStatusStatement['values'];
}

/** Before everybody. */
const beginning: ISubscriberPlace = { createdAt: Number.MAX_SAFE_INTEGER, id: '', isNewer: false };

/** The column of each order. */
const sortColumns: Readonly<Record<SubscriberSortField, string>> = {
  [SubscriberSortField.address]: 'address',
  [SubscriberSortField.createdAt]: 'createdAt',
  [SubscriberSortField.quarantinedAt]: 'quarantinedAt',
};

const newestFirst: ISubscriberSort = { field: SubscriberSortField.createdAt, isDescending: true };

/**
 * SQL for whether a subscriber of the page `?1` is told by `?2`, stands as `?3`, has `?4` in the address and is `?5`; empty for
 * any.
 */
const isWantedSql = `pageId = ?1 AND (?2 = '' OR channel = ?2) AND (?3 = '' OR state = ?3)
  AND (?4 = '' OR instr(lower(address), ?4) > 0) AND (?5 = '' OR id = ?5)`;

/** SQL for whether somebody stands before the place `?6`, `?7` in the list with the newest first. */
const isBeforeSql = '(createdAt > ?6 OR (createdAt = ?6 AND id < ?7))';

/** @returns the values of {@link isWantedSql}. */
function toFilterValues(
  pageId: string,
  { channel, id, state, text = '' }: ISubscriberFilter,
): readonly string[] {
  return [pageId, channel ?? '', state ?? '', text.trim().toLowerCase(), id ?? ''];
}

/** Counts and lists the subscribers of a page (F50, SP-89, SP-90; design appendix §D, screen 10). */
export class SubscriberListService {
  /** @param reader - reads the database. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Counts everybody.
   *
   * @param pageId - the page.
   * @returns how many there are of each channel and state; nothing for those without anybody.
   */
  countAll(pageId: string): Promise<ISubscriberCount[]> {
    return this.reader.readAll<ISubscriberCount>({
      sql: `SELECT channel, state, COUNT(*) AS count FROM subscriber WHERE pageId = ?1
        GROUP BY channel, state ORDER BY channel, state`,
      values: [pageId],
    });
  }

  /**
   * Lists subscribers.
   *
   * @param pageId - the page.
   * @param query - which of them. A text is looked for as it is: no sign in it means anything else.
   * @returns that part of the list, and how long the whole is.
   */
  async list(pageId: string, query: ISubscriberListQuery): Promise<ISubscriberListPart> {
    const { field, isDescending } = query.sort ?? newestFirst;
    const [subscribers, total] = await Promise.all([
      this.readRows(pageId, query, {
        sql: `ORDER BY ${sortColumns[field]} ${isDescending ? 'DESC' : 'ASC'}, id LIMIT ?6 OFFSET ?7`,
        values: [query.count, query.offset],
      }),
      this.countRows(pageId, query),
    ]);
    return { subscribers, total };
  }

  /**
   * Lists subscribers by their id, for a script that reads everybody: whoever leaves meanwhile moves nobody else.
   *
   * @param pageId - the page.
   * @param filter - which of them.
   * @param after - the last id the script has, whether or not that person is still there; empty for the first part.
   * @param count - how many at most.
   * @returns the next of them.
   */
  listAfter(
    pageId: string,
    filter: ISubscriberFilter,
    after: string,
    count: number,
  ): Promise<IListedSubscriber[]> {
    return this.readRows(pageId, filter, {
      sql: 'AND id > ?6 ORDER BY id LIMIT ?7',
      values: [after, count],
    });
  }

  /**
   * Lists subscribers, the newest first, for a person who turns the pages.
   *
   * @param pageId - the page.
   * @param filter - which of them.
   * @param count - how many at most.
   * @param place - beside whom the part is; the beginning when left out.
   * @returns that part of the list.
   */
  async listNewest(
    pageId: string,
    filter: ISubscriberFilter,
    count: number,
    { createdAt, id, isNewer }: ISubscriberPlace = beginning,
  ): Promise<INewestSubscribers> {
    const [rows, total] = await Promise.all([
      this.readRows(pageId, filter, {
        sql: isNewer
          ? `AND ${isBeforeSql} ORDER BY createdAt, id DESC LIMIT ?8`
          : 'AND (createdAt < ?6 OR (createdAt = ?6 AND id > ?7)) ORDER BY createdAt DESC, id LIMIT ?8',
        values: [createdAt, id, count],
      }),
      this.countRows(pageId, filter),
    ]);
    const subscribers = isNewer ? rows.toReversed() : rows;
    const [first] = subscribers;
    const beforeCount =
      first === undefined
        ? 0
        : await this.countRows(pageId, filter, {
            sql: `AND ${isBeforeSql}`,
            values: [first.createdAt, first.id],
          });
    return { subscribers, total, firstNumber: beforeCount + 1 };
  }

  /**
   * Finds those whom a person on the server names.
   *
   * @param typed - the whole address, however it is spelled, or the id.
   * @returns them: one address can have a row for each channel.
   */
  findNamed(typed: string): Promise<IFoundSubscriber[]> {
    return this.reader.readAll<IFoundSubscriber>({
      sql: 'SELECT id, pageId, channel, state FROM subscriber WHERE id = ?1 OR address IN (?1, ?2) ORDER BY id',
      values: [typed.trim(), toSubscriberAddress(typed) ?? ''],
    });
  }

  private async readRows(
    pageId: string,
    filter: ISubscriberFilter,
    { sql, values }: IRowChoice,
  ): Promise<IListedSubscriber[]> {
    const rows = await this.reader.readAll<IListedSubscriberRow>({
      sql: `SELECT id, channel, address, state, isWholePage, createdAt, quarantinedAt,
          (SELECT json_group_array(componentId) FROM (SELECT componentId FROM subscriberComponent
            WHERE subscriberId = subscriber.id ORDER BY componentId)) AS componentIdsJson
        FROM subscriber WHERE ${isWantedSql} ${sql}`,
      values: [...toFilterValues(pageId, filter), ...values],
    });
    return rows.map(({ componentIdsJson, isWholePage, ...row }) => ({
      ...row,
      isWholePage: isWholePage === 1,
      componentIds: JSON.parse(componentIdsJson) as string[],
    }));
  }

  private async countRows(
    pageId: string,
    filter: ISubscriberFilter,
    { sql, values }: IRowChoice = { sql: '', values: [] },
  ): Promise<number> {
    const [size] = await this.reader.readAll<Pick<ISubscriberCount, 'count'>>({
      sql: `SELECT COUNT(*) AS count FROM subscriber WHERE ${isWantedSql} ${sql}`,
      values: [...toFilterValues(pageId, filter), ...values],
    });
    return size?.count ?? 0;
  }
}
