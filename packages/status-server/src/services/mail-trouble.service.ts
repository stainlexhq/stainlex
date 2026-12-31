import {
  DeliveryState,
  type IStatusReader,
  StatusConfigPart,
  SubscriberChannel,
} from '@stainlex/status';

import { expiredReasons } from '../constants/delivery-rules.constant.js';
import { teamAlertWords } from '../constants/team-alert-words.constant.js';
import type { IPartTrouble } from '../interfaces/i-part-trouble.js';
import { partSubjectSeparator } from './server-part-name.function.js';
import type { TeamAlertService } from './team-alert.service.js';

/** Why the queue waits. */
interface IPauseRow {
  reason: string;
}

/** How many messages were lost, by cause. */
interface ILostRow {
  untestedCount: number;
  refusedCount: number;
  /** What `delivery` keeps of one that the provider did not take; `null` when there is none. */
  lastReason: string | null;
}

const { expired, sent } = DeliveryState;

/**
 * SQL for what was lost on the page `?1` since mail last went out well: since the last notice of the same kind of which something
 * was sent and nothing was lost. So the team hears of a cause once, however many notices it costs, and a server that starts anew
 * knows it as well. `?2` is the reason of what was lost without a test.
 */
const lostSql = `SELECT COUNT(*) FILTER (WHERE delivery.reason = ?2) AS untestedCount,
    COUNT(*) FILTER (WHERE delivery.reason <> ?2) AS refusedCount,
    MAX(delivery.reason) FILTER (WHERE delivery.reason <> ?2) AS lastReason
  FROM notice CROSS JOIN delivery ON delivery.noticeId = notice.id AND delivery.state = '${expired}'
  WHERE notice.pageId = ?1 AND json_extract(notice.countsJson, '$.${expired}') > 0 AND NOT EXISTS (
    SELECT 1 FROM notice AS later WHERE later.pageId = notice.pageId AND later.subjectKind = notice.subjectKind
      AND later.createdAt > notice.createdAt AND later.finishedAt IS NOT NULL
      AND json_extract(later.countsJson, '$.${sent}') > 0 AND json_extract(later.countsJson, '$.${expired}') IS NULL)`;

/**
 * Tells the team what is wrong with the emails to subscribers: once of each cause, and once when it is over (F50, design part 2
 * §10.2).
 */
export class MailTroubleService {
  /**
   * @param reader - reads the database.
   * @param alerts - tells the team.
   */
  constructor(
    private readonly reader: IStatusReader,
    private readonly alerts: Pick<TeamAlertService, 'tellTroubles'>,
  ) {}

  /**
   * Tells what the team does not know yet. Call it after each run, and each minute while {@link hasNoted}: no run may follow.
   *
   * @param pageId - the page.
   */
  async tellTeam(pageId: string): Promise<void> {
    const [paused, lost] = await Promise.all([this.listPaused(), this.listLost(pageId)]);
    await this.alerts.tellTroubles(StatusConfigPart.email, [...paused, ...lost], []);
  }

  /**
   * Looks whether something is noted that may be over, or that the team has still to hear.
   *
   * @returns whether {@link tellTeam} would have anything to look at. It costs one small read.
   */
  async hasNoted(): Promise<boolean> {
    const rows = await this.reader.readAll<object>({
      sql: 'SELECT 1 FROM stoppedPart WHERE substr(part, 1, length(?1)) = ?1 LIMIT 1',
      values: [`${StatusConfigPart.email}${partSubjectSeparator}`],
    });
    return rows.length > 0;
  }

  /** @returns that nothing goes out, in the provider's words. */
  private async listPaused(): Promise<IPartTrouble[]> {
    const rows = await this.reader.readAll<IPauseRow>({
      sql: 'SELECT reason FROM mailPause WHERE channel = ?1',
      values: [SubscriberChannel.email],
    });
    const { subject, text } = teamAlertWords.mailPaused;
    return rows.map(({ reason }) => ({
      ...{ subject, code: 'Status/MailPaused', reason: text(reason) },
    }));
  }

  /** @returns each cause for which messages were not sent in time, with how many. */
  private async listLost(pageId: string): Promise<IPartTrouble[]> {
    const [lost] = await this.reader.readAll<ILostRow>({
      sql: lostSql,
      values: [pageId, expiredReasons.untested],
    });
    const { lastReason = null, refusedCount = 0, untestedCount = 0 } = lost ?? {};
    const { refused, untested } = teamAlertWords.mailLost;
    const troubles: IPartTrouble[] = [];
    if (untestedCount > 0) {
      const reason = untested.text(untestedCount);
      troubles.push({ subject: untested.subject, code: 'Status/SenderNotVerified', reason });
    }
    if (refusedCount > 0) {
      const reason = refused.text(refusedCount, lastReason ?? '');
      troubles.push({ subject: refused.subject, code: 'Status/MailPaused', reason });
    }
    return troubles;
  }
}
