import { type IStatusFeed, StatusFeedState } from '@stainlex/monitor';
import { type ComponentCheckService, type IComponentCheck, isFeedQuiet } from '@stainlex/status';
import type { IClock } from '@stainlex/writer-kit';

import type { AdminIconName } from '../constants/admin-icons.constant.js';
import { checkWords } from '../constants/check-words.constant.js';
import type { IAdminPage } from '../interfaces/i-admin-page.js';
import type { ICheckStanding } from '../interfaces/i-check-standing.js';
import type { ILocatedCheck } from '../interfaces/i-located-check.js';
import type { IMonitorView } from '../interfaces/i-monitor-view.js';
import type { FeedSourceService } from './feed-source.service.js';
import { formatDay } from './format-day.function.js';

const { failing, notRun, passing, skipped, slow } = StatusFeedState;

/** How a check can stand, the worst first: what one location says that is worst is what the screen shows. */
const statesFromWorst: readonly StatusFeedState[] = [failing, slow, skipped, notRun, passing];

const markByState: Readonly<Record<StatusFeedState, AdminIconName>> = {
  [passing]: 'ok',
  [failing]: 'major',
  [slow]: 'degraded',
  [skipped]: 'unknown',
  [notRun]: 'unknown',
};

/** Reads the monitor's checks for the screens (F50, design part 2 §6.3), from the feeds that the tick has kept. */
export class MonitorViewService {
  /**
   * @param sources - the feeds.
   * @param checks - which of the checks watch a component.
   * @param clock - the only source of now.
   * @param isConnected - whether `status.yml` names a history to read.
   */
  constructor(
    private readonly sources: FeedSourceService,
    private readonly checks: ComponentCheckService,
    private readonly clock: IClock,
    private readonly isConnected: boolean,
  ) {}

  /**
   * Reads the checks as they are now.
   *
   * @param page - the page, whose time zone the times are in.
   * @returns the view.
   */
  async readView(page: IAdminPage): Promise<IMonitorView> {
    const [keptFeeds, watched] = await Promise.all([
      this.sources.list(),
      this.checks.list(page.id),
    ]);
    const feeds = keptFeeds.map(({ feed }) => feed);
    const names = new Set([
      ...feeds.flatMap(({ checks }) => Object.keys(checks)),
      ...watched.map(({ checkName }) => checkName),
    ]);
    const choices = [...names].sort().map((checkName) => ({
      checkName,
      standing: this.describeStanding(checkName, feeds, page.timeZone),
      watched: watched.filter((one: IComponentCheck) => one.checkName === checkName),
    }));
    return { isConnected: this.isConnected, hasFeed: feeds.length > 0, choices };
  }

  /** How a check stands over all locations: the worst that one with news says. */
  private describeStanding(
    checkName: string,
    feeds: readonly IStatusFeed[],
    timeZone: string,
  ): ICheckStanding {
    const nowMs = this.clock.now().getTime();
    const having = feeds.filter(({ checks }) => Object.hasOwn(checks, checkName));
    if (having.length === 0) {
      return { mark: 'unknown', text: checkWords.missing, isFailing: false };
    }
    const located = having
      .filter((feed) => !isFeedQuiet(feed, nowMs))
      .flatMap(({ location, checks }): ILocatedCheck[] => {
        const check = checks[checkName];
        return check === undefined ? [] : [{ location, check }];
      })
      .sort(
        (left, right) =>
          statesFromWorst.indexOf(left.check.state) - statesFromWorst.indexOf(right.check.state),
      );
    const [worst] = located;
    if (worst === undefined) {
      return { mark: 'unknown', text: checkWords.silent, isFailing: false };
    }
    const { location, check } = worst;
    const { state, since } = check;
    const word = checkWords.standings[state];
    const standing = located.length > 1 && state !== passing ? checkWords.at(word, location) : word;
    return {
      mark: markByState[state],
      isFailing: state === failing || state === slow,
      text:
        state === passing
          ? standing
          : checkWords.since(standing, this.formatTime(Date.parse(since), nowMs, timeZone)),
    };
  }

  /** @returns a moment as its time, with the day before it unless that is today. */
  private formatTime(atMs: number, nowMs: number, timeZone: string): string {
    const time = new Intl.DateTimeFormat('en-GB', {
      ...{ timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' },
    }).format(atMs);
    const day = formatDay(atMs, timeZone);
    return day === formatDay(nowMs, timeZone) ? time : `${day}, ${time}`;
  }
}
