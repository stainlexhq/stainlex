import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { SubscriberChannel } from '../enums/subscriber-channel.enum.js';
import type { ILastChangeRow } from '../interfaces/i-last-change-row.js';
import type { ILocalDay } from '../interfaces/i-local-day.js';
import type { IPageTimeZoneRow } from '../interfaces/i-page-time-zone-row.js';
import type { ISiteContent } from '../interfaces/i-site-content.js';
import type { ISiteWindow } from '../interfaces/i-site-window.js';
import type { IStatusReader } from '../ports/status-reader.port.js';
import type { LinkedPageStateService } from './linked-page-state.service.js';
import type { LocalTimeService } from './local-time.service.js';
import type { SiteFiguresService } from './site-figures.service.js';
import type { SiteRowsService } from './site-rows.service.js';

/** What `publish.json` calls a change. */
interface IChangeMarkRow {
  mark: string | null;
}

/** The row of `mailTest`. */
interface IPassedMailTestRow {
  passedSender: string | null;
}

/** The services whose answers change while nobody changes the page. */
interface IPresentServices {
  /** Cuts the days. */
  localTimes: LocalTimeService;
  /** Says what each line of the list of other status pages shows. */
  linkedPageStates: LinkedPageStateService;
}

/** How many days the page's uptime covers, today included. */
export const uptimeDayCount = 90;

/** Reads a page out of the database with the figures its public model needs (F50, design part 1 §5.3). */
export class SiteContentService {
  /**
   * @param reader - reads the store.
   * @param rows - reads the page's rows, all of one revision.
   * @param figures - works out the figures from them.
   * @param present - works out what depends on the present time.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly rows: SiteRowsService,
    private readonly figures: SiteFiguresService,
    private readonly present: IPresentServices,
  ) {}

  /**
   * Reads the page.
   *
   * @param pageId - the page.
   * @param nowMs - the present moment, which ends today.
   * @returns the page's content.
   * @throws Error when there is no such page, or when it changed while it was read. The next pass tries again.
   */
  async readContent(pageId: string, nowMs: number): Promise<ISiteContent> {
    const timeZone = await this.readTimeZone(pageId);
    const localDays = this.present.localTimes.cutLatestDays(uptimeDayCount, nowMs, timeZone);
    const window = toSiteWindow(localDays);
    const rows = await this.rows.readRows(pageId, window);
    if (rows?.page.timeZone !== timeZone) {
      throw new Error('The page got another time zone while it was read.');
    }
    const linkedPages = new Map(
      rows.linkedPages.map((row) => [
        row.id,
        this.present.linkedPageStates.resolve(row.isRead === 1, row),
      ]),
    );
    const linkedStates = [...linkedPages.values()].map(({ state }) => state);
    const figures = this.figures.workOutFigures({ ...rows, linkedStates }, localDays);
    const lastWrittenAtMs = await this.readLastWrittenAt(pageId);
    const lastChangeMark = await this.readChangeMark(pageId, rows.page.revision);
    const provedMailSender = await this.readProvedMailSender();
    return {
      ...{ rows, days: window, figures, linkedPages, provedMailSender },
      ...{ lastWrittenAtMs, lastChangeMark },
    };
  }

  /** Reads the zone the days are cut in, before the rows, which are read for those days. */
  private async readTimeZone(pageId: string): Promise<string> {
    const [page] = await this.reader.readAll<IPageTimeZoneRow>({
      sql: 'SELECT timeZone FROM page WHERE id = ?1',
      values: [pageId],
    });
    if (page === undefined) throw new Error(`There is no page ${pageId} to publish.`);
    return page.timeZone;
  }

  /** Reads whose test email has passed: no mail goes out for any other sender, so nobody may be asked to sign up. */
  private async readProvedMailSender(): Promise<string | null> {
    const [test] = await this.reader.readAll<IPassedMailTestRow>({
      sql: 'SELECT passedSender FROM mailTest WHERE channel = ?1',
      values: [SubscriberChannel.email],
    });
    return test?.passedSender ?? null;
  }

  /** Reads which change made a revision. */
  private async readChangeMark(pageId: string, revision: number): Promise<string | null> {
    const [change] = await this.reader.readAll<IChangeMarkRow>({
      sql: `SELECT mark FROM change WHERE pageId = ?1 AND json_extract(detailJson, '$.revision') = ?2
  ORDER BY at DESC LIMIT 1`,
      values: [pageId, revision],
    });
    return change?.mark ?? null;
  }

  /**
   * Reads when the content was last written. It is read after the rows: a change in between makes the time too late for this
   * pass, and the next one has that change. Read before them, the time would stay too early for good.
   *
   * @returns the time of the newest change with a revision, which only a content write has. What a restore takes back is written
   *   by the host and is no change of the text: it was written when the page said so, and the page keeps that time.
   */
  private async readLastWrittenAt(pageId: string): Promise<number | null> {
    const [change] = await this.reader.readAll<ILastChangeRow>({
      sql: `SELECT at FROM change WHERE pageId = ?1 AND json_extract(detailJson, '$.revision') IS NOT NULL AND actorKind <> ?2
  ORDER BY at DESC LIMIT 1`,
      values: [pageId, ChangeActorKind.host],
    });
    return change?.at ?? null;
  }
}

/**
 * @param days - days next to each other, the oldest first.
 * @returns the days from the first to the last, and the moment the first one begins.
 */
export function toSiteWindow(days: readonly ILocalDay[]): ISiteWindow {
  const [firstDay, lastDay] = [days.at(0), days.at(-1)];
  if (firstDay === undefined || lastDay === undefined) throw new Error('No day was cut.');
  return { firstDay: firstDay.date, lastDay: lastDay.date, startMs: firstDay.startsAt };
}
