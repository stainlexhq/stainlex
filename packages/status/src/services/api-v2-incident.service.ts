import { pageWords } from '../constants/page-words.constant.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IApiV2AffectedComponent } from '../interfaces/i-api-v2-affected-component.js';
import type { IApiV2Component } from '../interfaces/i-api-v2-component.js';
import type { ApiV2EventStatus, IApiV2Event } from '../interfaces/i-api-v2-event.js';
import type { IApiV2EventContext } from '../interfaces/i-api-v2-event-context.js';
import type { IApiV2Incident } from '../interfaces/i-api-v2-incident.js';
import type { IApiV2Maintenance } from '../interfaces/i-api-v2-maintenance.js';
import type { IApiV2Update } from '../interfaces/i-api-v2-update.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteEventUpdate } from '../interfaces/i-site-event-update.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISiteStatusChange } from '../interfaces/i-site-status-change.js';
import type { TimeWriter } from './offset-time.function.js';

/** Turns the model's events into the incidents and maintenances of the `/api/v2` files (F50, task 1766, raw 15 §9.2). */
export class ApiV2IncidentService {
  /**
   * @param model - the public model.
   * @param components - its components, mapped.
   * @param writeTime - writes a time.
   * @returns all its incidents, the newest start first.
   */
  mapIncidents(
    model: ISiteModel,
    components: readonly IApiV2Component[],
    writeTime: TimeWriter,
  ): IApiV2Incident[] {
    const context = createContext(model, components, writeTime);
    return model.events
      .filter(({ kind }) => kind === EventKind.incident)
      .map((event) => ({ ...this.mapEvent(event, context), reminder_intervals: null }));
  }

  /**
   * @param model - the public model.
   * @param components - its components, mapped.
   * @param writeTime - writes a time.
   * @returns all its planned downtime, the newest start first.
   */
  mapMaintenances(
    model: ISiteModel,
    components: readonly IApiV2Component[],
    writeTime: TimeWriter,
  ): IApiV2Maintenance[] {
    const context = createContext(model, components, writeTime);
    return model.events
      .filter(({ kind }) => kind === EventKind.maintenance)
      .map((event) => ({
        ...this.mapEvent(event, context),
        scheduled_for: writeOptionalTime(event.scheduledForMs, writeTime),
        scheduled_until: writeOptionalTime(event.scheduledUntilMs, writeTime),
      }));
  }

  /**
   * @returns what both kinds have. `components` has those still on the page, since nothing else is known of one that left;
   *   what Statuspage does with such a one is UNCONFIRMED.
   */
  private mapEvent(event: ISiteEvent, context: IApiV2EventContext): IApiV2Event {
    const { componentsById, page, writeTime } = context;
    const hasPostmortem = event.state === PublicEventState.resolved && event.postmortem !== null;
    return {
      id: event.id,
      name: event.name,
      status: hasPostmortem ? 'postmortem' : toStatus(event.state),
      created_at: writeTime(event.publishedAtMs),
      updated_at: writeTime(event.updatedAtMs),
      monitoring_at: writeOptionalTime(event.monitoringAtMs, writeTime),
      resolved_at: writeOptionalTime(event.resolvedAtMs, writeTime),
      impact: event.impact,
      shortlink: `${page.url}/incidents/${encodeURIComponent(event.id)}`,
      started_at: writeTime(event.startedAtMs),
      page_id: page.id,
      incident_updates: event.updates.map((update) => this.mapUpdate(update, event.id, context)),
      components: event.components.flatMap(
        ({ componentId }) => componentsById.get(componentId) ?? [],
      ),
    };
  }

  /** @returns one update. */
  private mapUpdate(
    update: ISiteEventUpdate,
    eventId: string,
    context: IApiV2EventContext,
  ): IApiV2Update {
    const { writeTime } = context;
    return {
      id: update.id,
      status: toStatus(update.state),
      body: toBody(update),
      incident_id: eventId,
      created_at: writeTime(update.createdAtMs),
      updated_at: writeTime(update.editedAtMs ?? update.createdAtMs),
      display_at: writeTime(update.displayAtMs),
      affected_components:
        update.components.length === 0
          ? null
          : update.components.map((change) => this.mapChange(change, context)),
      deliver_notifications: null,
      custom_tweet: null,
      tweet_id: null,
    };
  }

  /** @returns what an update changed about a component. UNCONFIRMED: the ` - ` between the group's name and its own. */
  private mapChange(
    { componentId, name, oldStatus, newStatus }: ISiteStatusChange,
    { componentsById }: IApiV2EventContext,
  ): IApiV2AffectedComponent {
    const groupId = componentsById.get(componentId)?.group_id ?? null;
    const group = groupId === null ? undefined : componentsById.get(groupId);
    return {
      code: componentId,
      name: group === undefined ? name : `${group.name} - ${name}`,
      old_status: oldStatus,
      new_status: newStatus,
    };
  }
}

/** @returns what every event of a model is mapped with. */
function createContext(
  { page }: ISiteModel,
  components: readonly IApiV2Component[],
  writeTime: TimeWriter,
): IApiV2EventContext {
  return {
    page,
    componentsById: new Map(components.map((component) => [component.id, component])),
    writeTime,
  };
}

/** @returns the state as Statuspage has it. It has none for "cancelled" (F50, design part 2 §8.3). */
function toStatus(state: PublicEventState): ApiV2EventStatus {
  return state === PublicEventState.cancelled ? PublicEventState.completed : state;
}

/** @returns the text of an update. One that cancels says so first, because its state no longer does. */
function toBody({ state, text }: ISiteEventUpdate): string {
  if (state !== PublicEventState.cancelled) return text;
  return [pageWords.events.wasCancelled, text].filter((part) => part !== '').join('\n\n');
}

/** @returns a time that may not have come. */
function writeOptionalTime(moment: number | null, writeTime: TimeWriter): string | null {
  return moment === null ? null : writeTime(moment);
}
