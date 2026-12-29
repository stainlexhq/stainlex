import { componentStatusesFromWorst } from '../constants/component-statuses.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IApiV2Component } from '../interfaces/i-api-v2-component.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteGroup } from '../interfaces/i-site-group.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { TimeWriter } from './offset-time.function.js';

/** Turns the parts of the page into the components of the `/api/v2` files (F50, task 1766, raw 15 §9.2). */
export class ApiV2ComponentService {
  /**
   * Maps the components, and the groups, which are components there too.
   *
   * @remarks
   * Components a page shows only while they fail are in the list, with `only_show_if_degraded`. A group without components
   * is not: Statuspage has none (raw 15 §2.1).
   *
   * @param model - the public model.
   * @param writeTime - writes a time.
   * @returns them in the page's order, each group before its own components.
   */
  mapComponents(
    { components, groups, page }: ISiteModel,
    writeTime: TimeWriter,
  ): IApiV2Component[] {
    const groupsById = new Map(groups.map((group) => [group.id, group]));
    const componentsByGroup = Map.groupBy(components, ({ groupId }) => groupId);
    return components.flatMap((component) => {
      const mapped = this.mapComponent(component, page.id, writeTime);
      const group = component.groupId === null ? undefined : groupsById.get(component.groupId);
      const siblings = componentsByGroup.get(component.groupId) ?? [];
      const isFirstOfGroup = group !== undefined && siblings[0] === component;
      return isFirstOfGroup
        ? [this.mapGroup(group, siblings, page.id, writeTime), mapped]
        : [mapped];
    });
  }

  /** @returns a component that is no group. */
  private mapComponent(
    component: ISiteComponent,
    pageId: string,
    writeTime: TimeWriter,
  ): IApiV2Component {
    return {
      id: component.id,
      name: component.name,
      status: component.shownStatus,
      created_at: writeTime(component.createdAtMs),
      updated_at: writeTime(component.updatedAtMs),
      position: component.position,
      description: component.description,
      showcase: component.uptime !== null,
      start_date: component.startDate,
      group_id: component.groupId,
      page_id: pageId,
      group: false,
      only_show_if_degraded: component.isShownOnlyWhenDegraded,
    };
  }

  /** @returns a group. UNCONFIRMED: that its status is the worst of its components'. */
  private mapGroup(
    group: ISiteGroup,
    components: readonly ISiteComponent[],
    pageId: string,
    writeTime: TimeWriter,
  ): IApiV2Component {
    const worstStatus = componentStatusesFromWorst.find((status) =>
      components.some(({ shownStatus }) => shownStatus === status),
    );
    return {
      id: group.id,
      name: group.name,
      status: worstStatus ?? ComponentStatus.operational,
      created_at: writeTime(group.createdAtMs),
      updated_at: writeTime(group.updatedAtMs),
      position: group.position,
      description: group.description,
      showcase: false,
      start_date: null,
      group_id: null,
      page_id: pageId,
      group: true,
      only_show_if_degraded: false,
      components: components.map((component) => component.id),
    };
  }
}
