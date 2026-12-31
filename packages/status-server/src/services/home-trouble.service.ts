import { importPath } from '../constants/import-rules.constant.js';
import { importScreenWords } from '../constants/import-screen-words.constant.js';
import { importSourceWords } from '../constants/import-source-words.constant.js';
import { findLackingImport } from './import-hold.function.js';
import { ComponentStatus, pageWords, stateByStatus, StatusConfigPart } from '@stainlex/status';

import { homeWords } from '../constants/home-words.constant.js';
import { incidentsInList, openIncidentStates } from '../constants/incident-choices.constant.js';
import { subscribersPath } from '../constants/subscribers-path.constant.js';
import { tellWords } from '../browser/tell-words.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { IFailedPartRow } from '../interfaces/i-failed-part-row.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IHomeView } from '../interfaces/i-home-view.js';
import type { IMailTroubleText } from '../interfaces/i-mail-trouble-text.js';
import type { IPublicationRow } from '../interfaces/i-publication-row.js';
import { toComponentPath } from './component-facts.function.js';
import type { HomeCheckTroubleService } from './home-check-trouble.service.js';
import type { HomeLinkedPageTroubleService } from './home-linked-page-trouble.service.js';
import { renderTroubleRow } from './home-trouble-row.function.js';
import { renderIncidentRow, renderOpenTime } from './incident-facts.function.js';
import { renderMark } from './incident-preview.function.js';
import { formatClockBeside } from './incident-time.function.js';
import { mailTroubleTexts } from './mail-trouble-note.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { describeServerPart } from './server-part-name.function.js';

const { publishing: publishingWords, parts: partWords, wrong: wrongWords } = homeWords;

/**
 * Finds what is wrong now, for Home (F50, design part 1 §2 and part 2 §9.1).
 *
 * @remarks
 * Each state of the design's table that the team must act on is one method that gives its rows, and `listTroubles` puts them
 * in order. A new state, such as a monitor that has gone quiet, adds its method there. A part of the tick needs none: when
 * it fails, it is a row of `stoppedPart`.
 */
export class HomeTroubleService {
  /**
   * @param parts - what Home is built from.
   * @param checks - finds the components whose checks fail while the page does not say so.
   * @param linkedPages - finds the listed status pages that are in trouble or silent.
   */
  constructor(
    private readonly parts: Pick<IHomeScreenParts, 'content' | 'reader' | 'offParts'>,
    private readonly checks: HomeCheckTroubleService,
    private readonly linkedPages: HomeLinkedPageTroubleService,
  ) {}

  /**
   * Lists what is wrong, the worst first: what keeps readers from hearing anything, then what they read, then what only the
   * team misses.
   *
   * @param view - who looks, and the page.
   * @param publication - how publishing goes.
   * @returns the rows; none when nothing is wrong.
   */
  async listTroubles(view: IHomeView, publication: IPublicationRow): Promise<SafeHtml[]> {
    const [importRows, incidents, failingChecks, linkedPages, failedParts] = await Promise.all([
      this.listStoppedImport(view),
      this.listIncidents(view),
      this.checks.listTroubles(view),
      this.linkedPages.listTroubles(view),
      this.listFailedParts(view),
    ]);
    return [
      ...describePublishing(view, publication),
      ...importRows,
      ...incidents,
      ...failingChecks,
      ...listSetByHand(view),
      ...linkedPages,
      ...failedParts,
      ...this.listOffParts(view),
      ...listStrayFiles(publication),
    ];
  }

  /** @returns the line about an import that was stopped before the incidents were here. Only an owner can go on with it. */
  private async listStoppedImport({ member, nowMs }: IHomeView): Promise<SafeHtml[]> {
    const source = await findLackingImport(this.parts.reader, nowMs);
    if (source === null) return [];
    const { goOn, stoppedTitle } = importScreenWords.writing;
    const { lacking } = importSourceWords[source].stopped;
    const isOwner = member.role === MemberRole.owner;
    const title = safeHtml`<span class="row-title">${stoppedTitle}</span>`;
    const button = safeHtml`<a class="button button-secondary button-small" href="${importPath}">${goOn}</a>`;
    const text = isOwner ? lacking : `${lacking} ${partWords.tellOwner}`;
    return [
      renderTroubleRow(title, text, isOwner ? button : renderMark('degraded', partWords.stopped)),
    ];
  }

  private async listIncidents({ page, nowMs, zone }: IHomeView): Promise<SafeHtml[]> {
    const query = { states: openIncidentStates, limit: incidentsInList };
    const open = await this.parts.content.incidents.list(page.id, query);
    return open.map((entry) => renderIncidentRow(entry, renderOpenTime(entry, nowMs, zone.zoneId)));
  }

  /** @returns the parts of the server that failed, but for publishing, which has its own line. */
  private async listFailedParts(view: IHomeView): Promise<SafeHtml[]> {
    const rows = await this.parts.reader.readAll<IFailedPartRow>({
      // `publishing: …` is a change that did not fit, which waits for a person and is in that list.
      sql: `SELECT part, stoppedAt FROM stoppedPart WHERE backAt IS NULL AND part <> ?1 AND part NOT LIKE ?1 || ': %'
  ORDER BY stoppedAt, part`,
      values: [StatusConfigPart.publishing],
    });
    const offParts: readonly string[] = this.parts.offParts;
    return rows
      .filter(({ part }) => !offParts.includes(part))
      .map(({ part, stoppedAt }) => {
        const since = formatClockBeside(stoppedAt, view.nowMs, view.zone.zoneId);
        const mail = mailTroubleTexts.get(part);
        if (mail !== undefined) return renderMailTrouble(since, mail);
        const text = `${partWords.stoppedSince(since)} ${describeHelp(view, partWords.stoppedWhy)}`;
        return renderTroubleRow(renderPart(part), text, renderMark('degraded', partWords.stopped));
      });
  }

  private listOffParts(view: IHomeView): SafeHtml[] {
    const text = `${partWords.offText} ${describeHelp(view, partWords.offWhy)}`;
    return this.parts.offParts.map((part) =>
      renderTroubleRow(renderPart(part), text, renderMark('unknown', partWords.off)),
    );
  }
}

/** @returns the line about emails that subscribers do not get, with the way to where more is said of them. */
function renderMailTrouble(since: string, { state, text }: IMailTroubleText): SafeHtml {
  const title = safeHtml`<a class="row-title" href="${subscribersPath}">${tellWords.counts.title}</a>`;
  const said = `${partWords.stoppedSince(since)} ${text}`;
  return renderTroubleRow(title, said, renderMark('major', state));
}

/** @returns the line about files in `emergency/` with a name that stainlex never gives. */
function listStrayFiles({ strayFileCount }: IPublicationRow): SafeHtml[] {
  const { state, text, title } = homeWords.strayFiles;
  const heading = safeHtml`<span class="row-title">${title}</span>`;
  return strayFileCount === 0
    ? []
    : [renderTroubleRow(heading, text(strayFileCount), renderMark('unknown', state))];
}

/** @returns the line about a page that readers do not have yet. Only an owner reads the store's own answer. */
function describePublishing(
  { member, nowMs, zone }: IHomeView,
  { failingSince, publishedAt, lastError }: IPublicationRow,
): SafeHtml[] {
  if (failingSince === null) {
    return [];
  }
  const toTime = (atMs: number): string => formatClockBeside(atMs, nowMs, zone.zoneId);
  const seen =
    publishedAt === null ? publishingWords.neverSeen : publishingWords.seen(toTime(publishedAt));
  const reason =
    member.role === MemberRole.owner && lastError !== null
      ? safeHtml`<p>${publishingWords.reason} ${lastError}</p>`
      : '';
  return [
    safeHtml`<li class="row-long"><div><span class="row-title">${publishingWords.title}</span><p>${publishingWords.failing(toTime(failingSince))} ${seen} ${publishingWords.again}</p>${reason}</div>${renderMark('major', publishingWords.state)}</li>
`,
  ];
}

/** @returns the components that somebody set to something else than working, where nothing that is open says it too. */
function listSetByHand({ components, claims }: IHomeView): SafeHtml[] {
  const claimedIds = new Set(claims.map(({ componentId }) => componentId));
  return components
    .filter(({ archivedAt, ownStatus }) => {
      return archivedAt === null && ownStatus !== ComponentStatus.operational;
    })
    .filter(({ id }) => !claimedIds.has(id))
    .map((component) => {
      const { name, ownStatus } = component;
      const title = safeHtml`<a class="row-title" href="${toComponentPath(component)}">${name}</a>`;
      const mark = renderMark(stateByStatus[ownStatus], pageWords.statuses[ownStatus].label);
      return renderTroubleRow(title, wrongWords.byHand, mark);
    });
}

/** @returns where an owner finds out more; anybody else can only tell one. */
function describeHelp({ member }: IHomeView, ownerText: string): string {
  return member.role === MemberRole.owner ? ownerText : partWords.tellOwner;
}

/** @returns what a part, or one thing about it, is called at the start of a line, such as `Team alerts by Slack`. */
function renderPart(part: string): SafeHtml {
  const label = describeServerPart(part);
  return safeHtml`<span class="row-title">${label.charAt(0).toUpperCase()}${label.slice(1)}</span>`;
}
