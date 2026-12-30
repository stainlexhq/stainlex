import { LeaseName, logLine, toSafeText } from '@stainlex/status';

import { linkedPageReading } from '../constants/linked-page-reading.constant.js';
import { linkedPageWords } from '../constants/linked-page-words.constant.js';
import { ServerJob } from '../enums/server-job.enum.js';
import type { ILinkedPageTroubleParts } from '../interfaces/i-linked-page-trouble-parts.js';
import type { IListedPage } from '../interfaces/i-linked-page-turn.js';
import type { ITickPart } from '../interfaces/i-tick-part.js';
import { formatMoment } from './format-moment.function.js';
import { linkedPageListPath } from './linked-page-facts.function.js';
import { listReadPages } from './list-read-pages.function.js';
import { readPage } from './read-page.function.js';

const { namedAtMost, toldAfterMs } = linkedPageReading;

/** @returns one line of the message about a silent page. */
function describeSilence({ line, read }: IListedPage): string {
  const readAt = read?.readAt ?? null;
  const { neverRead, silentSince } = linkedPageWords;
  const since = readAt === null ? neverRead : silentSince(formatMoment(readAt));
  return `${toSafeText(line.name)}: ${since} ${read?.problem ?? ''}`;
}

/** @returns the lines of the message about some silent pages: the first ones, and how many more there are. */
function describeAll(silent: readonly IListedPage[]): string[] {
  const restCount = silent.length - namedAtMost;
  return [
    ...silent.slice(0, namedAtMost).map(describeSilence),
    ...(restCount > 0 ? [linkedPageWords.andMore(restCount)] : []),
  ];
}

/**
 * Tells the team of the listed status pages that have given no state for half an hour (F50, hub design H3.4): once until a
 * page answers again, all in one message.
 *
 * @remarks
 * It has a loop of its own beside the tick, because a mail server can take minutes, and the next tick would wait for it.
 */
export class LinkedPageTroubleService implements ITickPart {
  readonly leaseName = LeaseName.linkedPageTrouble;

  readonly configPart = ServerJob.linkedPageTrouble;

  /** The silent pages that the log names already, while nobody has heard of them. */
  private loggedIds: ReadonlySet<string> = new Set();

  /** @param parts - finds what there is to tell, and tells it. */
  constructor(private readonly parts: ILinkedPageTroubleParts) {}

  /** Tells what the team does not know yet. What nobody heard is told again a minute later. */
  async run(): Promise<void> {
    const { alerts, adminUrl, linkedPages, store } = this.parts;
    const page = await readPage(store.reader);
    if (page === null) return;
    const silent = (await listReadPages(linkedPages, page.id)).filter((one) => this.isUntold(one));
    this.logNew(silent);
    if (silent.length === 0) return;
    const alert = {
      title: linkedPageWords.silentTitle,
      text: describeAll(silent).join('\n'),
      link: adminUrl === null ? null : new URL(linkedPageListPath, adminUrl).href,
    };
    if (alerts.hasChannels && !(await alerts.tell(alert))) return;
    await store.outsideWrites.write([
      {
        // A page that has answered while the message was on its way begins anew.
        sql: `UPDATE linkedPageRead SET isTold = 1
  WHERE problem IS NOT NULL AND linkedPageId IN (SELECT value FROM json_each(?1))`,
        values: [JSON.stringify(silent.map(({ line }) => line.id))],
      },
    ]);
  }

  /** Writes to the log what it does not name yet: while no channel takes the message, it is tried again every minute. */
  private logNew(silent: readonly IListedPage[]): void {
    const unlogged = silent.filter(({ line }) => !this.loggedIds.has(line.id));
    this.loggedIds = new Set(silent.map(({ line }) => line.id));
    if (unlogged.length === 0) return;
    this.parts.reportFailure(
      logLine`Status/LinkedPageUnreadable: ${describeAll(unlogged).join(' ')}`,
    );
  }

  /** Keeps nothing: the log and the team have it, and the next minute tries again. */
  noteFailure(): Promise<void> {
    return Promise.resolve();
  }

  /** @returns whether a page has been silent for long, also counted from its last change, and the team does not know. */
  private isUntold({ line, read }: IListedPage): boolean {
    if (read === undefined || read.problem === null || read.isTold === 1) return false;
    const silentSinceMs = Math.max(read.readAt ?? 0, line.updatedAt);
    return this.parts.clock.now().getTime() - silentSinceMs >= toldAfterMs;
  }
}
