import type { IStatusReader } from '@stainlex/status';

import type { IFoundSubscriber } from '../interfaces/i-found-subscriber.js';
import type {
  IListedSubscriber,
  ISubscriberCount,
  ISubscriberFilter,
  ISubscriberListPart,
  ISubscriberListQuery,
} from '../interfaces/i-listed-subscriber.js';
import { toSubscriberAddress } from './subscriber-address.function.js';

/** A subscriber as the database has them. */
interface IListedSubscriberRow extends Omit<IListedSubscriber, 'isWholePage'> {
  isWholePage: 0 | 1;
}

/** SQL for whether a subscriber of the page `?1` is told by `?2`, stands as `?3` and has `?4` in the address; empty for any. */
const isWantedSql = `pageId = ?1 AND (?2 = '' OR channel = ?2) AND (?3 = '' OR state = ?3)
  AND (?4 = '' OR instr(lower(address), ?4) > 0)`;

/** @returns the values of {@link isWantedSql}. */
function toFilterValues(
  pageId: string,
  { channel, state, text = '' }: ISubscriberFilter,
): readonly string[] {
  return [pageId, channel ?? '', state ?? '', text.trim().toLowerCase()];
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
   * Lists subscribers, the newest first.
   *
   * @param pageId - the page.
   * @param query - which of them. A text is looked for as it is: no sign in it means anything else.
   * @returns that part of the list, and how long the whole is.
   */
  async list(pageId: string, query: ISubscriberListQuery): Promise<ISubscriberListPart> {
    const values = toFilterValues(pageId, query);
    const [rows, [size]] = await Promise.all([
      this.reader.readAll<IListedSubscriberRow>({
        sql: `SELECT id, channel, address, state, isWholePage, createdAt,
            (SELECT COUNT(*) FROM subscriberComponent WHERE subscriberId = subscriber.id) AS componentCount
          FROM subscriber WHERE ${isWantedSql} ORDER BY createdAt DESC, id LIMIT ?5 OFFSET ?6`,
        values: [...values, query.count, query.offset],
      }),
      this.reader.readAll<Pick<ISubscriberCount, 'count'>>({
        sql: `SELECT COUNT(*) AS count FROM subscriber WHERE ${isWantedSql}`,
        values,
      }),
    ]);
    const subscribers = rows.map((row) => ({ ...row, isWholePage: row.isWholePage === 1 }));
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
