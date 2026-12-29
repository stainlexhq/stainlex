import { EventKind } from '../enums/event-kind.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { IPageEvents } from '../interfaces/i-page-events.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { PageTimeService } from './page-time.service.js';

/** How many days ahead downtime is news. */
const soonDays = 7;

/** How many days past events stay on the front page, today included. */
const pastDays = 14;

/** The states in which an event is over. */
const endedStates: readonly PublicEventState[] = [
  PublicEventState.resolved,
  PublicEventState.completed,
  PublicEventState.cancelled,
];

/**
 * Sorts the model's events into the places of the front page (F50 look §4).
 *
 * @remarks
 * Today is the model's newest day and not the clock's, so that the same model gives the same bytes.
 */
export class PageEventsService {
  /** @param time - reads days. */
  constructor(private readonly time: PageTimeService) {}

  /**
   * @param model - the public model.
   * @returns its events by place; older ones are only in the history.
   */
  sortEvents({ events, days, page }: ISiteModel): IPageEvents {
    const open = events.filter(({ state }) => !endedStates.includes(state));
    const downtime = open.filter(({ kind }) => kind === EventKind.maintenance);
    const planned = downtime
      .filter(({ state }) => state === PublicEventState.scheduled)
      .sort((one, other) => readPlannedStart(one) - readPlannedStart(other));
    const lastSoonDay = this.time.addDays(days.lastDay, soonDays);
    const isSoon = (event: ISiteEvent): boolean =>
      this.time.toDay(readPlannedStart(event), page.timeZone) <= lastSoonDay;
    const firstPastDay = this.time.addDays(days.lastDay, 1 - pastDays);
    return {
      openIncidents: open.filter(({ kind }) => kind === EventKind.incident),
      runningDowntime: downtime.filter(({ state }) => state !== PublicEventState.scheduled),
      soonDowntime: planned.filter(isSoon),
      laterDowntime: planned.filter((event) => !isSoon(event)),
      pastEvents: events
        .filter(({ state }) => endedStates.includes(state))
        .filter((event) => this.time.toDay(readEnd(event), page.timeZone) >= firstPastDay)
        .sort((one, other) => readEnd(other) - readEnd(one)),
    };
  }
}

/**
 * @param event - a downtime.
 * @returns when it is planned to begin.
 */
export function readPlannedStart(event: ISiteEvent): number {
  return event.scheduledForMs ?? event.startedAtMs;
}

/**
 * @param event - an event that is over.
 * @returns when it ended.
 */
export function readEnd(event: ISiteEvent): number {
  return event.resolvedAtMs ?? event.updatedAtMs;
}
