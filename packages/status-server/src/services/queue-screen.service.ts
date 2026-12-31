import { DeliveryState, type IStatusReader, SubscriberChannel } from '@stainlex/status';

import { formatCount } from '../browser/format-count.js';
import { deliveryRules } from '../constants/delivery-rules.constant.js';
import { subscriberScreenWords } from '../constants/subscriber-screen-words.constant.js';
import { testEmailPath } from '../constants/test-email-path.constant.js';
import type { IMailQueue, IMailQueuePause } from '../interfaces/i-mail-queue.js';
import type { ISubscriberView } from '../interfaces/i-subscriber-screen.js';
import { renderMessage } from './admin-message.function.js';
import { renderPanel } from './incident-facts.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import type { SendSwitchService } from './send-switch.service.js';

const { queue: words } = subscriberScreenWords;
const { sending, waiting } = DeliveryState;

/** How many emails of a page are not over yet. */
type QueueCountRow = Pick<IMailQueue, 'waitingCount' | 'sendingCount'>;

/** @returns whether mail goes out, in one sentence. */
function describeSwitch({ isOn, pause }: IMailQueue): string {
  if (isOn === null) return words.notSetUp;
  if (pause !== null) return words.held;
  return isOn ? words.on : words.off;
}

/**
 * Reads and draws how the emails to subscribers stand (F50, design part 2 §10.2 and appendix §D, screen 10): whether they go
 * out, how many wait, and why nothing leaves. It has counts and nobody's address, so every role may see it.
 */
export class QueueScreenService {
  /**
   * @param reader - reads the database.
   * @param sendSwitch - knows whether a test email has passed; `null` while `status.yml` lets nobody sign up for emails.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly sendSwitch: Pick<SendSwitchService, 'isOn'> | null,
  ) {}

  /**
   * Reads how it stands. While there is a row of `mailPause` the provider has taken nothing since it refused a message, and Home says
   * so. Whether that stops messages that have not been tried yet (`isForAll`) is for the queue alone: with few people there are none.
   *
   * @param pageId - the page.
   * @returns it. A message whose place a newer update takes does not count, because it is never sent.
   */
  async read(pageId: string): Promise<IMailQueue> {
    const [isOn, [counts], [pause = null]] = await Promise.all([
      this.sendSwitch === null ? null : this.sendSwitch.isOn(),
      this.reader.readAll<QueueCountRow>({
        sql: `SELECT COUNT(CASE WHEN state = '${waiting}' THEN 1 END) AS waitingCount,
            COUNT(CASE WHEN state = '${sending}' THEN 1 END) AS sendingCount
          FROM delivery WHERE state IN ('waiting','sending') AND newerNoticeId IS NULL
            AND noticeId IN (SELECT id FROM notice WHERE pageId = ?1 AND finishedAt IS NULL)`,
        values: [pageId],
      }),
      this.reader.readAll<IMailQueuePause>({
        sql: 'SELECT since, untilAt, reason FROM mailPause WHERE channel = ?1',
        values: [SubscriberChannel.email],
      }),
    ]);
    const { sendingCount = 0, waitingCount = 0 } = counts ?? {};
    return { isOn, sendingCount, waitingCount, pause: isOn === true ? pause : null };
  }

  /**
   * Draws the message above the screen while the provider takes nothing.
   *
   * @param queue - how it stands.
   * @param view - who looks.
   * @returns since when, why and how it goes on; nothing while mail leaves.
   */
  renderPause(
    { pause }: IMailQueue,
    { nowMs, zone }: Pick<ISubscriberView, 'nowMs' | 'zone'>,
  ): SafeHtml | string {
    if (pause === null) return '';
    const { reason, since, untilAt } = pause;
    // A pause that ends later than any does was written by a clock that is wrong, and the queue does not keep to it.
    const isWaiting = untilAt > nowMs && untilAt <= nowMs + Math.max(...deliveryRules.pauseMs);
    const text = words.paused(
      formatClockBeside(since, nowMs, zone.zoneId),
      reason.replace(/\.$/, ''),
      isWaiting ? words.nextAt(formatClockBeside(untilAt, nowMs, zone.zoneId)) : words.nextNow,
    );
    return renderMessage({ tone: 'bad', isQuiet: true, title: words.pausedTitle, text });
  }

  /**
   * Draws the panel.
   *
   * @param queue - how it stands.
   * @param isOwner - whether whoever looks may open the screen of the test email.
   * @returns the panel.
   */
  renderPanel(queue: IMailQueue, isOwner: boolean): SafeHtml {
    const { isOn, sendingCount, waitingCount } = queue;
    const linkText = isOn === null ? words.setUpLink : words.testLink;
    const link = isOwner ? safeHtml` <a href="${testEmailPath}">${linkText}</a>` : '';
    const counts: ReadonlyArray<readonly [string, number]> = [
      [words.waiting, waitingCount],
      [words.sending, sendingCount],
    ];
    const rows = counts
      .filter(([, count]) => count > 0)
      .map(
        ([label, count]) =>
          safeHtml`<li><span>${label}</span><span class="figure">${formatCount(count)}</span></li>
`,
      );
    const nothing = rows.length === 0 ? safeHtml`<li class="muted">${words.nothing}</li>` : '';
    return renderPanel(
      words.title,
      safeHtml`<ul class="rows"><li><div>${describeSwitch(queue)}${link}</div></li>
${rows}${nothing}</ul>`,
    );
  }
}
