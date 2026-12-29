import { stateByStatus, troubleStatuses } from '../constants/page-states.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import type { IPartSection } from '../interfaces/i-part-section.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteDays } from '../interfaces/i-site-days.js';
import type { ISiteGroup } from '../interfaces/i-site-group.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { renderPageIcon, renderPageState } from './page-icon.function.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import type { TroubleDaysService } from './trouble-days.service.js';
import type { UptimeBarService } from './uptime-bar.service.js';
import { listVisibleComponents } from './visible-components.function.js';

const words = pageWords.parts;

/** With more parts than this, groups start closed (F50, design part 3 §11). */
const mostPartsShownOpen = 100;

/** The parts of the page in their groups, with their uptime (F50 look §6). */
export class ComponentListService {
  /**
   * @param time - writes days.
   * @param bars - draws a part's days.
   * @param troubleDays - says them in words.
   */
  constructor(
    private readonly time: PageTimeService,
    private readonly bars: UptimeBarService,
    private readonly troubleDays: TroubleDaysService,
  ) {}

  /**
   * @param model - the public model.
   * @returns the panel; nothing when there is no part to show.
   */
  renderComponents(model: ISiteModel): SafeHtml | string {
    const components = listVisibleComponents(model.components);
    if (components.length === 0) return '';
    const withUptime = components.filter(({ uptime }) => uptime !== null);
    const hasUptime = withUptime.length > 0;
    const note = hasUptime ? safeHtml` <span class="small muted">${words.uptimeTitle}</span>` : '';
    return safeHtml`<section class="panel" data-status-key="parts" aria-labelledby="parts">
<div class="panel-header"><h2 class="panel-title" id="parts">${words.title}</h2>${note}</div>
${hasUptime ? this.renderAxis(model.days) : ''}${this.renderEntries(model, components)}${hasUptime ? this.renderLegend(model, withUptime) : ''}</section>
`;
  }

  /** @returns the groups and the parts without one, in the order the team gave them. */
  private renderEntries(
    { groups, days }: ISiteModel,
    components: readonly ISiteComponent[],
  ): SafeHtml {
    const areGroupsOpen = components.length <= mostPartsShownOpen;
    return safeHtml`${arrangeSections(groups, components).map(
      ({ group, before, components: own }) =>
        group === null
          ? this.renderAlone(own, before, days)
          : this.renderGroup(group, own, days, areGroupsOpen),
    )}`;
  }

  /** @returns a group, which is open when it has trouble. */
  private renderGroup(
    { id, name, description }: ISiteGroup,
    components: readonly ISiteComponent[],
    days: ISiteDays,
    isOpenAnyway: boolean,
  ): SafeHtml {
    const isOpen =
      isOpenAnyway || components.some(({ shownStatus }) => troubleStatuses.includes(shownStatus));
    return safeHtml`<details class="part-group" data-status-key="group:${id}"${isOpen ? ' open' : ''}><summary>${renderPageIcon('chevron')}<h3>${name}${renderDescription(description)}</h3></summary>
<ul data-status-key="parts-of:${id}">
${components.map((component) => this.renderComponent(component, days, 'h4'))}</ul></details>
`;
  }

  /** @returns the parts between two groups. The list's key names the group before it, which outlives any one part. */
  private renderAlone(
    components: readonly ISiteComponent[],
    before: string,
    days: ISiteDays,
  ): SafeHtml {
    return safeHtml`<ul class="part-list" data-status-key="alone-after:${before}">
${components.map((component) => this.renderComponent(component, days, 'h3'))}</ul>
`;
  }

  /** @returns one part: its name, its days and its state now. */
  private renderComponent(
    { id, name, description, shownStatus, uptime }: ISiteComponent,
    days: ISiteDays,
    heading: 'h3' | 'h4',
  ): SafeHtml {
    const bars = uptime === null ? '' : safeHtml`${this.bars.renderBars(name, uptime, days)}\n`;
    return safeHtml`<li class="part${uptime === null ? '' : ' part-with-uptime'}" data-status-key="part:${id}">
<${heading} class="part-name">${name}${renderDescription(description)}</${heading}>
${bars}${renderPageState(stateByStatus[shownStatus], pageWords.statuses[shownStatus].label)}
</li>
`;
  }

  /** @returns the first and the last day over the bars, for the eye only. */
  private renderAxis({ firstDay }: ISiteDays): SafeHtml {
    return safeHtml`<div class="part part-with-uptime uptime-head" aria-hidden="true"><span class="uptime-axis figure"><span>${this.time.formatShortDay(firstDay)}</span> <span>${words.today}</span></span></div>
`;
  }

  /** @returns what the bars mean, and the same days in words. */
  private renderLegend(model: ISiteModel, components: readonly ISiteComponent[]): SafeHtml {
    const lines = this.troubleDays.listDays(model, components);
    const inWords =
      lines.length === 0
        ? ''
        : safeHtml`<details class="uptime-words"><summary>${renderPageIcon('chevron')}${words.daysInWords}</summary>
<ul>
${lines}</ul></details>
`;
    const states = [...troubleStatuses]
      .reverse()
      .map(
        (status) =>
          safeHtml`<li class="state-${stateByStatus[status]}">${pageWords.statuses[status].label}</li>`,
      );
    return safeHtml`<div class="panel-footer uptime-foot">
<ul class="uptime-legend"><li class="is-good">${words.noTrouble}</li>${states}<li class="is-unknown">${words.noInformation}</li></ul>
${inWords}</div>
`;
  }
}

/** @returns what a part or a group is, as a muted line under its name; nothing when nobody wrote it. */
function renderDescription(description: string | null): SafeHtml | string {
  return description === null ? '' : safeHtml` <small>${description}</small>`;
}

/** @returns the groups with a part to show, and the parts without a group, by their position on the page. */
function arrangeSections(
  groups: readonly ISiteGroup[],
  components: readonly ISiteComponent[],
): IPartSection[] {
  const drawnGroups = groups.map((group) => ({
    group,
    position: group.position,
    components: components.filter(({ groupId }) => groupId === group.id),
  }));
  const alone = components
    .filter(({ groupId }) => groupId === null)
    .map((component) => ({ group: null, position: component.position, components: [component] }));
  const sections: IPartSection[] = [];
  const entries = [...drawnGroups.filter((entry) => entry.components.length > 0), ...alone];
  for (const { group, components: own } of entries.sort((a, b) => a.position - b.position)) {
    const last = sections.at(-1);
    if (group === null && last?.group === null) last.components.push(...own);
    else sections.push({ group, before: last?.group?.id ?? 'start', components: own });
  }
  return sections;
}
