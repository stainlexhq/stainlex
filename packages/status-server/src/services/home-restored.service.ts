import type { IRestoreFindings } from '@stainlex/status';

import { restoredWords as words } from '../constants/restored-words.constant.js';
import { MemberRole } from '../enums/member-role.enum.js';
import type { IHomeScreenParts } from '../interfaces/i-home-screen-parts.js';
import type { IHomeView } from '../interfaces/i-home-view.js';
import type { IMemberRouteContext } from '../interfaces/i-route-context.js';
import { toComponentPath } from './component-facts.function.js';
import { toDowntimePath } from './downtime-facts.function.js';
import { renderPanel, toIncidentPath } from './incident-facts.function.js';
import { formatDayAndClock } from './incident-time.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** What of Home the panel needs. */
type RestoredParts = Pick<
  IHomeScreenParts,
  'pages' | 'forms' | 'changeForms' | 'restoreMarks' | 'restoreCatchUp'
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
   * @returns the panel; nothing for a page that nobody has to look at. The button is there for an owner, once the public page
   *   was read: a press before that would let an old page out.
   */
  async renderRestored(view: IHomeView): Promise<SafeHtml | string> {
    const { page, member, nowMs, zone } = view;
    const mark = await this.parts.restoreMarks.readMark(page.id);
    if (mark === null) return '';
    const findings = mark.isCaughtUp ? await this.readFindings(page.id) : null;
    const since = words.since(formatDayAndClock(mark.restoredAt, nowMs, zone.zoneId));
    const isOwner = member.role === MemberRole.owner;
    const lines = [`${since} ${words.off}`, isOwner ? words.look : words.tellOwner];
    const rows =
      findings === null
        ? [...lines, words.waiting].map(renderLine)
        : [...lines.map(renderLine), ...listFindings(findings)];
    const button = isOwner && findings !== null ? this.renderButton(view) : '';
    return renderPanel(words.title, safeHtml`<ul class="rows">${rows}</ul>${button}`);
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

  /** @returns what the public page no longer shows; `null` while the public store cannot be read. */
  private async readFindings(pageId: string): Promise<IRestoreFindings | null> {
    // Publishing meets the same store, and says on Home what is wrong with it.
    return this.parts.restoreCatchUp?.readFindings(pageId).catch(() => null) ?? null;
  }

  private renderButton({ member, page }: IHomeView): SafeHtml {
    const { changeForms, forms } = this.parts;
    return safeHtml`<form class="panel-footer actions" method="post" action="/">${forms.renderToken(member)}${forms.renderHiddenFields(changeForms.createFields(page))}<button class="button">${words.button}</button></form>`;
  }
}

function renderLine(text: string): SafeHtml {
  return safeHtml`<li><p>${text}</p></li>
`;
}

/** @returns the rows about what a person has to decide or to know; none when the page shows all that the backup has. */
function listFindings({
  components,
  groups,
  incidents,
  ownChanges,
  unknownPageCount,
}: IRestoreFindings): readonly SafeHtml[] {
  const links = [
    ...incidents.map((one) => ({
      name: one.name,
      path: one.isDowntime ? toDowntimePath(one) : toIncidentPath(one),
    })),
    ...groups.map(({ name }) => ({ name, path: '/components' })),
    ...components.map((one) => ({ name: one.name, path: toComponentPath(one) })),
  ];
  return [
    ...(links.length === 0 ? [] : [renderLine(words.vanished)]),
    ...links.map(
      ({ name, path }) => safeHtml`<li><a class="row-title" href="${path}">${name}</a></li>
`,
    ),
    ...(unknownPageCount === 0 ? [] : [renderLine(words.unknownPages(unknownPageCount))]),
    ...listOwnChanges(ownChanges),
  ];
}

/** @returns what somebody wrote in an old copy of the database, for an owner to write again what is still needed. */
function listOwnChanges(ownChanges: IRestoreFindings['ownChanges']): readonly SafeHtml[] {
  if (ownChanges.length === 0) return [];
  return [
    renderLine(words.ownChanges(ownChanges.length)),
    ...ownChanges.flatMap(({ texts }) => texts).map((text) => renderLine(`“${text}”`)),
    safeHtml`<li><a class="row-title" href="/log">${words.changeLog}</a></li>
`,
  ];
}
