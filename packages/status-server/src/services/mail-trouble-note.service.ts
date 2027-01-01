import { type IStatusReader, StatusConfigPart } from '@stainlex/status';

import { subscribersPath } from '../constants/subscribers-path.constant.js';
import { teamAlertWords } from '../constants/team-alert-words.constant.js';
import { tellWords } from '../browser/tell-words.js';
import type { IIncidentScreenView } from '../interfaces/i-incident-screen-view.js';
import type { IMailTroubleText } from '../interfaces/i-mail-trouble-text.js';
import type { IStoppedPartRow } from '../interfaces/i-stopped-part-row.js';
import { renderIcon } from './admin-icon.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { partSubjectSeparator } from './server-part-name.function.js';

const { trouble: words } = tellWords;
const { mailLost, mailPaused } = teamAlertWords;

/** @returns the name under which `MailTroubleService` has noted a trouble. */
function toPart(subject: string): string {
  return `${StatusConfigPart.email}${partSubjectSeparator}${subject}`;
}

/** The part that says that nothing goes out. */
const pausedPart = toPart(mailPaused.subject);

/** What each trouble with the emails to subscribers means for whoever looks at Home. */
export const mailTroubleTexts: ReadonlyMap<string, IMailTroubleText> = new Map([
  [pausedPart, { text: words.paused, state: words.state }],
  [toPart(mailLost.refused.subject), { text: words.lost, state: words.lostState }],
  [toPart(mailLost.untested.subject), { text: words.untested, state: words.lostState }],
]);

/**
 * Says on the screens of open incidents and downtime that people do not get their emails (F50, design part 2 §10.2). It goes by what
 * the team was told, as Home does.
 */
export class MailTroubleNoteService {
  /** @param reader - reads what is noted. */
  constructor(private readonly reader: IStatusReader) {}

  /**
   * Draws the message.
   *
   * @param view - now, and the person's zone.
   * @returns the message; nothing while mail goes out.
   */
  async renderNote({
    nowMs,
    zone,
  }: Pick<IIncidentScreenView, 'nowMs' | 'zone'>): Promise<SafeHtml | string> {
    const [row] = await this.reader.readAll<Pick<IStoppedPartRow, 'stoppedAt'>>({
      sql: 'SELECT stoppedAt FROM stoppedPart WHERE part = ?1 AND backAt IS NULL',
      values: [pausedPart],
    });
    if (row === undefined) return '';
    const text = words.text(formatClockBeside(row.stoppedAt, nowMs, zone.zoneId));
    return safeHtml`<div class="message message-bad">${renderIcon('major')}<div class="message-body"><p><b>${words.title}</b> ${text} <a href="${subscribersPath}">${words.link}</a></p></div></div>
`;
  }
}
