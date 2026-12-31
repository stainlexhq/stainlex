import type { IRestoreFindings } from '@stainlex/status';

import { scopeLabels } from '../constants/people-words.constant.js';
import { restoredWords as words } from '../constants/restored-words.constant.js';
import { roleLabels } from '../constants/role-labels.constant.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IHomeView } from '../interfaces/i-home-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import { isKeyAlive } from './api-key.service.js';
import { toComponentPath } from './component-facts.function.js';
import { toDowntimePath } from './downtime-facts.function.js';
import { formatDay } from './format-day.function.js';
import { renderPanel, toIncidentPath } from './incident-facts.function.js';
import { formatDayAndClock } from './incident-time.function.js';
import { toPersonPath } from './person-path.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** A thing with the screen where somebody can change it. */
interface IScreenLink {
  name: string;
  path: string;
}

/** What of Home the panel needs. */
type RestoredParts = Pick<
  IHomeScreenParts,
  | 'pages'
  | 'forms'
  | 'changeForms'
  | 'members'
  | 'keys'
  | 'restoreMarks'
  | 'restoreCatchUp'
  | 'hasBackups'
>;

/**
 * Asks an owner to look at a page that was restored from a backup (F50, design part 3 §16.2). Until then the clock and email
 * are off.
 */
export class HomeRestoredService {
  /** @param parts - what Home is built from. */
  constructor(private readonly parts: RestoredParts) {}

  /**
   * Draws the panel.
   *
   * @param view - who looks, and the page.
   * @returns the panel, and the people and the keys of the backup; nothing for a page that nobody has to look at. The button
   *   is there once the public page was read: a press before that would let an old page out. Only an owner gets here, since
   *   nobody else has a session until then.
   */
  async renderRestored(view: IHomeView): Promise<SafeHtml | string> {
    const { page, nowMs, zone } = view;
    const mark = await this.parts.restoreMarks.readMark(page.id);
    if (mark === null) return '';
    const findings = mark.isCaughtUp ? await this.readFindings(page.id) : null;
    const since = words.since(formatDayAndClock(mark.restoredAt, nowMs, zone.zoneId));
    const lines = [`${since} ${words.off}`, words.look, this.describeLeavers()];
    const rows =
      findings === null
        ? [...lines, words.waiting].map(renderLine)
        : [
            ...lines.map(renderLine),
            ...listFindings(findings),
            ...(mark.isRepeated ? [renderLine(words.repeated)] : []),
            ...(mark.isRepeated || findings.ownChanges.length > 0 ? [logRow] : []),
          ];
    const button = findings === null ? '' : this.renderButton(view);
    const panel = renderPanel(words.title, safeHtml`<ul class="rows">${rows}</ul>${button}`);
    return safeHtml`${panel}
${await this.renderAccess(view)}`;
  }

  /**
   * Notes that an owner has looked.
   *
   * @param request - the sent form.
   * @param context - who sent it.
   * @returns the way back to Home.
   * @throws {RequestRefusedException} 400 when the form is not one of ours.
   */
  async confirm(request: Request, { member }: IMemberRouteContext): Promise<Response> {
    const { changeForms, pages, restoreMarks } = this.parts;
    const page = await pages.requirePage();
    const { change } = changeForms.readRequest(await request.formData(), page, member);
    const mark = await restoreMarks.readMark(page.id);
    if (mark?.isCaughtUp === true) await restoreMarks.confirm(change);
    return new Response(null, { status: 303, headers: { Location: '/' } });
  }

  /** @returns what an owner has to know of who left after the backup. */
  private describeLeavers(): string {
    return this.parts.hasBackups ? words.leaversTakenOut : words.leaversUnknown;
  }

  /** @returns what the public page no longer shows; `null` while the public store cannot be read. */
  private async readFindings(pageId: string): Promise<IRestoreFindings | null> {
    // Publishing meets the same store, and says on Home what is wrong with it.
    return this.parts.restoreCatchUp?.readFindings(pageId).catch(() => null) ?? null;
  }

  /** Draws who may come in and which keys will work after the press, each with the screen that ends it. */
  private async renderAccess({ nowMs, zone }: IHomeView): Promise<SafeHtml> {
    const [members, allKeys] = await Promise.all([
      this.parts.members.listMembers(),
      this.parts.keys.listKeys(),
    ]);
    const people = members
      .filter(({ disabledAt }) => disabledAt === null)
      .map((one) =>
        renderAccessRow(
          toPersonPath(one.id),
          one.name,
          `${roleLabels[one.role]}. ${one.email ?? ''}`,
        ),
      );
    const keys = allKeys
      .filter((key) => isKeyAlive(key, nowMs))
      .map(({ createdAt, id, makerName, name, scope }) => {
        const day = formatDay(createdAt, zone.zoneId);
        return renderAccessRow(
          `/people#key-${id}`,
          name,
          words.key(scopeLabels[scope], makerName, day),
        );
      });
    const keyRows = keys.length === 0 ? [renderLine(words.noKeys)] : keys;
    return safeHtml`${renderPanel(words.people, safeHtml`<ul class="rows">${people}</ul>`)}
${renderPanel(words.keys, safeHtml`<ul class="rows">${keyRows}</ul>`)}`;
  }

  private renderButton({ member, page }: IHomeView): SafeHtml {
    const { changeForms, forms } = this.parts;
    return safeHtml`<form class="panel-footer actions" method="post" action="/">${forms.renderToken(member)}${forms.renderHiddenFields(changeForms.createFields(page))}<button class="button">${words.button}</button></form>`;
  }
}

/** The way to all that was ever changed here. */
const logRow = safeHtml`<li><a class="row-title" href="/log">${words.changeLog}</a></li>
`;

function renderLine(text: string): SafeHtml {
  return safeHtml`<li><p>${text}</p></li>
`;
}

function renderLink({ name, path }: IScreenLink): SafeHtml {
  return safeHtml`<li><a class="row-title" href="${path}">${name}</a></li>
`;
}

/** @returns somebody or something of the backup, with the screen where it can be ended. */
function renderAccessRow(path: string, name: string, text: string): SafeHtml {
  return safeHtml`<li><div><a class="row-title" href="${path}">${name}</a><p>${text}</p></div></li>
`;
}

/** @returns the rows about what a person has to decide or to know; none when the page shows all that the backup has. */
function listFindings({
  components,
  groups,
  incidents,
  linkedPages,
  lostRecords,
  ownChanges,
  silentDowntimes,
  unknownPageCount,
}: IRestoreFindings): readonly SafeHtml[] {
  const links = [
    ...incidents.map((one) => ({
      name: one.name,
      path: one.isDowntime ? toDowntimePath(one) : toIncidentPath(one),
    })),
    ...groups.map(({ name }) => ({ name, path: '/components' })),
    ...components.map((one) => ({ name: one.name, path: toComponentPath(one) })),
    ...linkedPages.map(({ id, name }) => ({ name, path: `/status-hub/${id}` })),
  ];
  return [
    ...(links.length === 0 ? [] : [renderLine(words.vanished)]),
    ...links.map(renderLink),
    ...(unknownPageCount === 0 ? [] : [renderLine(words.unknownPages(unknownPageCount))]),
    ...(silentDowntimes.length === 0 ? [] : [renderLine(words.silentDowntimes)]),
    ...silentDowntimes.map((one) => renderLink({ name: one.name, path: toDowntimePath(one) })),
    ...(lostRecords.length === 0 ? [] : [renderLine(words.lostRecords)]),
    ...lostRecords.map((one) => renderLink({ name: one.name, path: toComponentPath(one) })),
    ...listOwnChanges(ownChanges),
  ];
}

/** @returns what somebody wrote in an old copy of the database, for an owner to write again what is still needed. */
function listOwnChanges(ownChanges: IRestoreFindings['ownChanges']): readonly SafeHtml[] {
  if (ownChanges.length === 0) return [];
  return [
    renderLine(words.ownChanges(ownChanges.length)),
    ...ownChanges.flatMap(({ texts }) => texts).map((text) => renderLine(`“${text}”`)),
  ];
}
