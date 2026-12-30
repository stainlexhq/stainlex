import type { IStatusReader } from '@stainlex/status';

import { SubscriberSortField } from '../enums/subscriber-sort-field.enum.js';
import type { IFoundSubscriber } from '../interfaces/i-found-subscriber.js';
import type {
  IListedSubscriber,
  ISubscriberCount,
  ISubscriberFilter,
  ISubscriberListPart,
  ISubscriberListQuery,
  ISubscriberSort,
} from '../interfaces/i-listed-subscriber.js';
import { toSubscriberAddress } from './subscriber-address.function.js';

/** A subscriber as the database has them. */
interface IListedSubscriberRow extends Omit<IListedSubscriber, 'componentIds' | 'isWholePage'> {
  isWholePage: 0 | 1;
  /** The ids of the components they chose, as the text of a JSON array. */
  componentIdsJson: string;
}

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
    const values = toFilterValues(pageId, query);
    const { field, isDescending } = query.sort ?? newestFirst;
    const [rows, [size]] = await Promise.all([
      this.reader.readAll<IListedSubscriberRow>({
        sql: `SELECT id, channel, address, state, isWholePage, createdAt, quarantinedAt,
            (SELECT json_group_array(componentId) FROM (SELECT componentId FROM subscriberComponent
              WHERE subscriberId = subscriber.id ORDER BY componentId)) AS componentIdsJson
          FROM subscriber WHERE ${isWantedSql} 
          ORDER BY ${sortColumns[field]} ${isDescending ? 'DESC' : 'ASC'}, id LIMIT ?6 OFFSET ?7`,
        values: [...values, query.count, query.offset],
      }),
      this.reader.readAll<Pick<ISubscriberCount, 'count'>>({
        sql: `SELECT COUNT(*) AS count FROM subscriber WHERE ${isWantedSql}`,
        values,
      }),
    ]);
    const subscribers = rows.map(({ componentIdsJson, isWholePage, ...row }) => ({
      ...row,
      isWholePage: isWholePage === 1,
      componentIds: JSON.parse(componentIdsJson) as string[],
    }));
    return { subscribers, total: size?.count ?? 0 };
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
}
