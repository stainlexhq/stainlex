import type { PageTimeService } from '@stainlex/status';

import { homeLimits } from '../constants/home-limits.constant.js';
import { homeWords as words } from '../constants/home-words.constant.js';
import { signInLinkRules } from '../constants/sign-in-link-rules.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { IHomeContext } from '../interfaces/i-home-context.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IHomeView } from '../interfaces/i-home-view.js';
import type { ILinkUseRow } from '../interfaces/i-link-use-row.js';
import { renderDowntimeRow } from './downtime-facts.function.js';
import type { HomeChecklistService } from './home-checklist.service.js';
import { renderPanel } from './incident-facts.function.js';
import { formatClockBeside, formatDayAndClock } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** Draws the second column of Home (F50, look guide §4): what is planned, what is left to set up, and how the server does. */
export class HomeContextService {
  /**
   * @param reader - reads the change log.
   * @param checklist - draws what is left of the set-up.
   * @param pageTime - writes days and times.
   */
  constructor(
    private readonly reader: IHomeScreenParts['reader'],
    private readonly checklist: HomeChecklistService,
    private readonly pageTime: PageTimeService,
  ) {}

  /**
   * Draws the column.
   *
   * @param view - who looks, and the page.
   * @param context - what was read for it.
   * @returns the panels.
   */
  async renderContext(view: IHomeView, context: IHomeContext): Promise<SafeHtml> {
    const [linkUses, checklist] = await Promise.all([
      this.renderLinkUses(view),
      this.checklist.renderChecklist(view.member),
    ]);
    return safeHtml`${this.renderPlanned(view, context)}
${linkUses}
${checklist}
${renderSystem(view, context)}`;
  }

  private renderPlanned(view: IHomeView, { planned, hasDue }: IHomeContext): SafeHtml {
    const rows = planned
      .slice(0, homeLimits.planned)
      .map((entry) => renderDowntimeRow(this.pageTime, view, entry));
    const emptyText = hasDue ? words.planned.nothingElse : words.planned.nothing;
    const empty = safeHtml`<li><p>${emptyText}</p></li>`;
    const others =
      planned.length > rows.length
        ? safeHtml`<p class="panel-footer"><a href="/downtime">${words.planned.all}</a></p>`
        : '';
    return renderPanel(
      words.planned.title,
      safeHtml`<ul class="rows">${rows.length === 0 ? empty : rows}</ul>${others}`,
    );
  }

  /** @returns who came in with a link of the host lately, which every owner is told (F50, design part 2 §9.5). */
  private async renderLinkUses({
    member,
    nowMs,
    page,
    zone,
  }: IHomeView): Promise<SafeHtml | string> {
    if (member.role !== MemberRole.owner) {
      return '';
    }
    // The first owner came in before there was a page, so that row has no page's id.
    const uses = await this.reader.readAll<ILinkUseRow>({
      sql: `SELECT member.name, change.at FROM change JOIN member ON member.id = change.targetId
  WHERE change.pageId IN (?1, '') AND change.action = ?2 AND change.at > ?3
  ORDER BY change.at DESC, change.rowid DESC LIMIT ?4`,
      values: [
        ...[page.id, signInLinkRules.useAction],
        ...[nowMs - homeLimits.linkUseShownMs, homeLimits.linkUses],
      ],
    });
    if (uses.length === 0) {
      return '';
    }
    const rows = uses.map(
      ({ name, at }) =>
        safeHtml`<li>${name}${renderTime(at, formatDayAndClock(at, nowMs, zone.zoneId))}</li>`,
    );
    return renderPanel(
      words.links.title,
      safeHtml`<ul class="panel-body system">${rows}</ul>
<p class="panel-footer">${words.links.text} <a href="/log?about=people">${words.links.log}</a></p>`,
    );
  }
}

/** @returns when the server last did what it does by itself. */
function renderSystem({ nowMs, zone }: IHomeView, { publication }: IHomeContext): SafeHtml {
  const { publishedAt } = publication;
  const time =
    publishedAt === null
      ? safeHtml`<span>${words.system.never}</span>`
      : renderTime(publishedAt, formatClockBeside(publishedAt, nowMs, zone.zoneId));
  return renderPanel(
    words.system.title,
    safeHtml`<ul class="panel-body system"><li>${words.system.published}${time}</li></ul>`,
  );
}

function renderTime(atMs: number, text: string): SafeHtml {
  return safeHtml`<time datetime="${new Date(atMs).toISOString()}">${text}</time>`;
}
