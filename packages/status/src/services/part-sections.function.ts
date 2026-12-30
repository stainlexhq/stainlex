import type { ISiteComponent } from '../interfaces/i-site-component.js';
import { troubleStatuses } from '../constants/page-states.constant.js';
import type { IPartSection } from '../interfaces/i-part-section.js';
import type { ISiteGroup } from '../interfaces/i-site-group.js';
import { renderPageIcon } from './page-icon.function.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

/** With more parts than this, groups start closed (F50, design part 3 §11). */
const mostPartsShownOpen = 100;

/** Draws one part as a list item; its heading is one level under that of the list it is in. */
export type PartDrawing = (component: ISiteComponent, heading: 'h3' | 'h4') => SafeHtml;

/**
 * Draws the parts in their groups, in the order the team gave them (F50 look §6).
 *
 * @param groups - the page's groups.
 * @param components - the parts to draw.
 * @param renderPart - draws one of them.
 * @returns the groups, which fold, and the lists of the parts without one.
 */
export function renderPartSections(
  groups: readonly ISiteGroup[],
  components: readonly ISiteComponent[],
  renderPart: PartDrawing,
): SafeHtml {
  const areGroupsOpen = components.length <= mostPartsShownOpen;
  return safeHtml`${arrangeSections(groups, components).map(({ group, before, components: own }) =>
    group === null
      ? renderAlone(own, before, renderPart)
      : renderGroup(group, own, areGroupsOpen, renderPart),
  )}`;
}

/**
 * @param description - what a part or a group is.
 * @returns it as a muted line under the name; nothing when nobody wrote it.
 */
export function renderDescription(description: string | null): SafeHtml | string {
  return description === null ? '' : safeHtml` <small>${description}</small>`;
}

/** @returns a group, which is open when it has trouble. */
function renderGroup(
  { id, name, description }: ISiteGroup,
  components: readonly ISiteComponent[],
  isOpenAnyway: boolean,
  renderPart: PartDrawing,
): SafeHtml {
  const isOpen =
    isOpenAnyway || components.some(({ shownStatus }) => troubleStatuses.includes(shownStatus));
  return safeHtml`<details class="part-group" data-status-key="group:${id}"${isOpen ? ' open' : ''}><summary>${renderPageIcon('chevron')}<h3>${name}${renderDescription(description)}</h3></summary>
<ul data-status-key="parts-of:${id}">
${components.map((component) => renderPart(component, 'h4'))}</ul></details>
`;
}

/** @returns the parts between two groups. The list's key names the group before it, which outlives any one part. */
function renderAlone(
  components: readonly ISiteComponent[],
  before: string,
  renderPart: PartDrawing,
): SafeHtml {
  return safeHtml`<ul class="part-list" data-status-key="alone-after:${before}">
${components.map((component) => renderPart(component, 'h3'))}</ul>
`;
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
