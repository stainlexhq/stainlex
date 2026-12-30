import {
  type ApiV2EventStatus,
  type IDowntime,
  type IIncident,
  type IIncidentUpdate,
  type IIncidentUpdateComponent,
  type IApiV2AffectedComponent,
  type IncidentState,
  type IStatusContentServices,
  PublicEventState,
  removeTrailingSlashes,
  toApiV2Body,
  toApiV2PartName,
  toApiV2Status,
} from '@stainlex/status';

import type { IApiEventContext } from '../interfaces/i-api-event-context.js';
import type {
  ApiDraftStatus,
  IApiIncident,
  IApiIncidentUpdate,
} from '../interfaces/i-api-incident.js';
import type { IJsonObject } from '../interfaces/i-json-value.js';
import { toApiTime } from './api-time.function.js';
import { toApiComponent } from './to-api-component.function.js';

/** What we do not have, or not yet; see `IApiIncident`. */
const absentParts = {
  ...({ incident_impacts: [] } as const),
  ...({ postmortem_body: null, postmortem_body_last_updated_at: null } as const),
  ...({ postmortem_ignored: false, postmortem_notified_subscribers: false } as const),
  ...({ postmortem_notified_twitter: false, postmortem_published_at: null } as const),
  ...({ scheduled_reminded_at: null, reminder_intervals: null } as const),
};

/** Turns incidents and planned downtime into what the API answers (F50, SP-173, appendix §D). */
export class ApiEventMapperService {
  /**
   * @param content - reads the components.
   * @param publicUrl - where readers open the page; `null` when `status.yml` does not say.
   */
  constructor(
    private readonly content: IStatusContentServices,
    private readonly publicUrl: string | null,
  ) {}

  /**
   * Maps the incidents of one answer.
   *
   * @param pageId - the page.
   * @param events - the incidents and downtimes.
   * @returns them in the same order.
   */
  async mapEvents(
    pageId: string,
    events: ReadonlyArray<IIncident | IDowntime>,
  ): Promise<IApiIncident[]> {
    const context = await this.readContext(pageId);
    return events.map((event) => this.toApiIncident(event, context));
  }

  /**
   * Maps one, for an answer about it alone.
   *
   * @param pageId - the page.
   * @param event - the incident or the downtime.
   * @returns it with Statuspage's keys.
   */
  async mapEvent(pageId: string, event: IIncident | IDowntime): Promise<IApiIncident> {
    return this.toApiIncident(event, await this.readContext(pageId));
  }

  private toApiIncident(event: IIncident | IDowntime, context: IApiEventContext): IApiIncident {
    const { id, updates, publishedAt } = event;
    const isPublic = publishedAt !== null;
    const publicUrl = this.publicUrl === null ? null : removeTrailingSlashes(this.publicUrl);
    return {
      ...absentParts,
      ...mapWindow(event),
      ...mapTelling(event),
      id,
      page_id: context.pageId,
      name: event.name,
      metadata: JSON.parse(event.metadataJson ?? '{}') as IJsonObject,
      status: toApiStatus(event.state),
      impact: event.impactOverride ?? event.impact,
      impact_override: event.impactOverride,
      created_at: toApiTime(event.createdAt),
      updated_at: toApiTime(event.updatedAt),
      started_at: toApiTime(event.startedAt),
      monitoring_at: toOptionalTime(event.monitoringAt),
      resolved_at: toOptionalTime(event.resolvedAt),
      shortlink:
        isPublic && publicUrl !== null ? `${publicUrl}/incidents/${encodeURIComponent(id)}` : null,
      // What was said while it was a draft stays with the team.
      incident_updates: updates
        .filter((update) => update.isPublic || !isPublic)
        .map((update) => mapUpdate(update, event, context))
        .toReversed(),
      components: mapComponents(event, context),
    };
  }

  private async readContext(pageId: string): Promise<IApiEventContext> {
    const [components, groups] = await Promise.all([
      this.content.components.listWithArchived(pageId),
      this.content.componentGroups.list(pageId),
    ]);
    return {
      pageId,
      componentsById: new Map(components.map((component) => [component.id, component])),
      groupsById: new Map(groups.map((group) => [group.id, group])),
    };
  }
}

/** @returns the components an incident names that are still on the page; what Statuspage does with another is UNCONFIRMED. */
function mapComponents(
  { components }: IIncident,
  { componentsById, pageId }: IApiEventContext,
): IApiIncident['components'] {
  return components.flatMap(({ id }) => {
    const component = componentsById.get(id);
    return component?.archivedAt === null ? [toApiComponent(component, pageId)] : [];
  });
}

/** @returns when a downtime is, and what happens by itself; nothing of it for an incident. */
function mapWindow(
  event: IIncident | IDowntime,
): Pick<
  IApiIncident,
  | 'scheduled_for'
  | 'scheduled_until'
  | 'scheduled_auto_in_progress'
  | 'scheduled_auto_completed'
  | 'auto_transition_to_maintenance_state'
  | 'auto_transition_to_operational_state'
> {
  const isDowntime = 'steps' in event;
  return {
    scheduled_for: isDowntime ? toApiTime(event.scheduledFor) : null,
    scheduled_until: isDowntime ? toApiTime(event.scheduledUntil) : null,
    scheduled_auto_in_progress: isDowntime && event.steps.start.isOn,
    scheduled_auto_completed: isDowntime && event.steps.end.isOn,
    auto_transition_to_maintenance_state: isDowntime && event.steps.claim.isOn,
    auto_transition_to_operational_state: isDowntime && event.steps.release.isOn,
  };
}

/** @returns of which moments of a downtime people are told; of none for an incident. */
function mapTelling(
  event: IIncident | IDowntime,
): Pick<
  IApiIncident,
  | 'scheduled_remind_prior'
  | 'auto_transition_deliver_notifications_at_start'
  | 'auto_transition_deliver_notifications_at_end'
> {
  const telling = 'steps' in event ? event.steps.telling : null;
  return {
    scheduled_remind_prior: telling?.isReminding === true,
    auto_transition_deliver_notifications_at_start: telling?.isTellingStart === true,
    auto_transition_deliver_notifications_at_end: telling?.isTellingEnd === true,
  };
}

function mapUpdate(
  update: IIncidentUpdate,
  { id: incidentId, isBackfilled }: IIncident,
  context: IApiEventContext,
): IApiIncidentUpdate {
  const { state, body, components } = update;
  const publicState = findPublicState(state);
  return {
    id: update.id,
    incident_id: incidentId,
    status: toApiStatus(state),
    body: publicState === undefined ? body : toApiV2Body({ state: publicState, text: body }),
    affected_components:
      components.length === 0 ? null : components.map((change) => mapChange(change, context)),
    created_at: toApiTime(update.createdAt),
    updated_at: toApiTime(update.editedAt ?? update.createdAt),
    display_at: toApiTime(update.displayAt),
    deliver_notifications: update.isTellingWanted && !isBackfilled,
    ...{ custom_tweet: null, tweet_id: null, twitter_updated_at: null },
    wants_twitter_update: false,
  };
}

function mapChange(
  { id, oldStatus, newStatus }: IIncidentUpdateComponent,
  { componentsById, groupsById }: IApiEventContext,
): IApiV2AffectedComponent {
  const component = componentsById.get(id);
  const group = groupsById.get(component?.groupId ?? '');
  return {
    code: id,
    name: toApiV2PartName(component?.name ?? '', group?.name),
    old_status: oldStatus,
    new_status: newStatus,
  };
}

/** @returns the state in the enum of the public ones, which has the same words; `undefined` for a draft's. */
function findPublicState(state: IncidentState): PublicEventState | undefined {
  return Object.values(PublicEventState).find((candidate) => String(candidate) === String(state));
}

/**
 * Names a state for the API.
 *
 * @param state - the state.
 * @returns the name that the `/api/v2` files have for it; a draft's own when readers never see it.
 */
export function toApiStatus(state: IncidentState): ApiV2EventStatus | ApiDraftStatus {
  const publicState = findPublicState(state);
  return publicState === undefined ? (state as ApiDraftStatus) : toApiV2Status(publicState);
}

function toOptionalTime(atMs: number | null): string | null {
  return atMs === null ? null : toApiTime(atMs);
}
