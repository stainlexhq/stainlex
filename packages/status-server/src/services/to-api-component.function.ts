import type { IComponent } from '@stainlex/status';

import type { IApiComponent } from '../interfaces/i-api-component.js';
import { toApiTime } from './api-time.function.js';

/**
 * Maps a component for the API, by itself or in an incident.
 *
 * @param component - the component.
 * @param pageId - the page it is on.
 * @returns the component with Statuspage's keys.
 */
export function toApiComponent(component: IComponent, pageId: string): IApiComponent {
  return {
    id: component.id,
    page_id: pageId,
    group_id: component.groupId,
    created_at: toApiTime(component.createdAt),
    updated_at: toApiTime(component.updatedAt),
    group: false,
    name: component.name,
    description: component.description,
    position: component.position,
    status: component.shownStatus,
    showcase: component.isUptimeShown,
    only_show_if_degraded: component.isShownOnlyWhenDegraded,
    automation_email: null,
    start_date: component.startDate,
  };
}
