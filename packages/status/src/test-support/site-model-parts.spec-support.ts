import { ComponentStatus } from '../enums/component-status.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import { LinkedPageState } from '../enums/linked-page-state.enum.js';
import { PublicEventState } from '../enums/public-event-state.enum.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteEventUpdate } from '../interfaces/i-site-event-update.js';
import type { ISiteLinkedPage } from '../interfaces/i-site-linked-page.js';
import type { ISiteUptimeRun } from '../interfaces/i-site-uptime-run.js';

/** @returns a component that works, with 90 days without trouble. */
export function createComponent(
  id: string,
  name: string,
  changes: Partial<ISiteComponent> = {},
): ISiteComponent {
  return {
    id,
    groupId: null,
    name,
    description: null,
    position: 0,
    startDate: null,
    createdAtMs: 0,
    updatedAtMs: 0,
    shownStatus: ComponentStatus.operational,
    ownStatus: ComponentStatus.operational,
    isShownOnlyWhenDegraded: false,
    uptime: createUptime(100, []),
    ...changes,
  };
}

/** @returns a line of the list of other status pages, whose page says that all is well. */
export function createLinkedPage(
  id: string,
  changes: Partial<ISiteLinkedPage> = {},
): ISiteLinkedPage {
  return {
    ...{ id, name: id, url: `https://${id}.example.com`, groupName: null, position: 0 },
    ...{ logoKey: null, createdAtMs: 0, updatedAtMs: 0 },
    ...{ state: LinkedPageState.operational, sinceMs: 0, stateBefore: null },
    ...changes,
  };
}

/** @returns the last 90 days of a component. */
export function createUptime(
  uptimePercent: number | null,
  runs: ISiteUptimeRun[],
): ISiteComponent['uptime'] {
  return { uptimePercent, runs, spans: [], importedDays: [] };
}

/** @returns one update of an event. */
export function createUpdate(
  id: string,
  state: PublicEventState,
  displayAt: string,
  text: string,
): ISiteEventUpdate {
  const displayAtMs = Date.parse(displayAt);
  return {
    id,
    state,
    text,
    displayAtMs,
    createdAtMs: displayAtMs,
    editedAtMs: null,
    components: [],
  };
}

/** @returns an incident that began at a time, or a downtime with the changes that make it one. */
export function createEvent(
  id: string,
  name: string,
  startedAt: string,
  changes: Partial<ISiteEvent> = {},
): ISiteEvent {
  const startedAtMs = Date.parse(startedAt);
  return {
    id,
    kind: EventKind.incident,
    state: PublicEventState.investigating,
    name,
    impact: IncidentImpact.minor,
    publishedAtMs: startedAtMs,
    updatedAtMs: startedAtMs,
    startedAtMs,
    monitoringAtMs: null,
    resolvedAtMs: null,
    scheduledForMs: null,
    scheduledUntilMs: null,
    postmortem: null,
    components: [],
    updates: [],
    ...changes,
  };
}

/** @returns a downtime planned for a window, not started. */
export function createDowntime(
  id: string,
  name: string,
  [startsAt, endsAt]: readonly [string, string],
  changes: Partial<ISiteEvent> = {},
): ISiteEvent {
  return createEvent(id, name, startsAt, {
    kind: EventKind.maintenance,
    state: PublicEventState.scheduled,
    impact: IncidentImpact.maintenance,
    scheduledForMs: Date.parse(startsAt),
    scheduledUntilMs: Date.parse(endsAt),
    ...changes,
  });
}

/** @returns days next to each other with one status. */
export function createRun(
  firstDay: string,
  status: ComponentStatus | null,
  dayCount = 1,
): ISiteUptimeRun {
  return { firstDay, dayCount, status };
}

/** @returns what an event says about a part. */
export function claim(
  componentId: string,
  name: string,
  status: ComponentStatus,
): ISiteEvent['components'][number] {
  return { componentId, name, status };
}
