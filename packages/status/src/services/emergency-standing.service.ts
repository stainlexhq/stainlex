import { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { IIncident } from '../interfaces/i-incident.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import { resolveDowntimeTimeline } from './downtime-timeline.function.js';
import type { IncidentImpactService } from './incident-impact.service.js';
import { resolveIncidentTimeline } from './incident-timeline.function.js';
import {
  type EventRecord,
  isDowntimeRecord,
  toEventRecord,
  toSiteEvent,
} from './site-event-record.function.js';

/** An event as readers see it, with what it claimed for components, and when. */
export interface IResolvedSiteEvent {
  event: ISiteEvent;
  claims: readonly IComponentClaim[];
}

/** Works out what follows from the updates of an incident or a downtime, without a database (F50, design part 1 §5.4). */
export class EmergencyStandingService {
  /** @param impacts - works out how bad an incident is. */
  constructor(private readonly impacts: IncidentImpactService) {}

  /**
   * @param event - a public event.
   * @returns what it claimed for components, and when.
   */
  resolveClaims(event: ISiteEvent): readonly IComponentClaim[] {
    const record = toEventRecord(event);
    return isDowntimeRecord(record)
      ? resolveDowntimeTimeline(record).claims
      : resolveIncidentTimeline(record.startedAt, record.updates).claims;
  }

  /**
   * Works out an event anew from its updates, as `IncidentRecordService` does.
   *
   * @param record - the event with its updates.
   * @param pageComponents - the components on the page, in its order.
   * @param replaced - the event as the page has it; `null` for a new one.
   * @returns the event as readers see it, and its claims.
   */
  resolveEvent(
    record: EventRecord,
    pageComponents: ReadonlyArray<Pick<ISiteComponent, 'id' | 'name'>>,
    replaced: ISiteEvent | null,
  ): IResolvedSiteEvent {
    if (isDowntimeRecord(record)) {
      const { claims, ...standing } = resolveDowntimeTimeline(record);
      const downtime = { ...record, ...standing, impact: IncidentImpact.maintenance };
      return { event: toSiteEvent(downtime, pageComponents, replaced), claims };
    }
    const timeline = resolveIncidentTimeline(record.startedAt, record.updates);
    const { claims, saidStatuses, ...standing } = timeline;
    const impact =
      this.findImpactByHand(replaced) ??
      this.impacts.resolveIncidentImpact(saidStatuses, standing.resolvedAt !== null);
    const incident: IIncident = { ...record, ...standing, impact };
    return { event: toSiteEvent(incident, pageComponents, replaced), claims };
  }

  /**
   * Finds out whether somebody set the impact by hand, which the page does not tell. It is so when the impact is not the one
   * that follows from the components. Then it stays, whatever an update says; else a worse outage makes the impact worse.
   *
   * @returns the impact that stays; `null` when it follows from the components.
   */
  private findImpactByHand(event: ISiteEvent | null): IncidentImpact | null {
    if (event === null) return null;
    const { startedAt, updates } = toEventRecord(event);
    const { resolvedAt, saidStatuses } = resolveIncidentTimeline(startedAt, updates);
    const impact = this.impacts.resolveIncidentImpact(saidStatuses, resolvedAt !== null);
    return impact === event.impact ? null : event.impact;
  }
}
