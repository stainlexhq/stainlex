import type { DomainException } from '@stainlex/diagnostics';

import { newestEventCount } from '../constants/newest-event-count.constant.js';
import type { IComponentClaim } from '../interfaces/i-component-claim.js';
import type { IEmergencyEventSource } from '../interfaces/i-emergency-event.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IEmergencyMerge, IEmergencyMergeSource } from '../interfaces/i-emergency-merge.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteImportedDay } from '../interfaces/i-site-imported-day.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISiteWindow } from '../interfaces/i-site-window.js';
import { applyToComponent, refuseUnknownComponents } from './emergency-component.function.js';
import type { EmergencyEventService } from './emergency-event.service.js';
import { isFarAhead, orderEmergencyFiles, readFileTime } from './emergency-fields.function.js';
import type { EmergencyStandingService, IResolvedSiteEvent } from './emergency-standing.service.js';
import type { LocalTimeService } from './local-time.service.js';
import { isEnded, readPlannedStart } from './page-events.service.js';
import { toSiteWindow, uptimeDayCount } from './site-content.service.js';
import { toEventRecord } from './site-event-record.function.js';
import type { SiteFiguresService } from './site-figures.service.js';

const dayMs = 86_400_000;

/** The files of one merge. */
interface IMergeFiles {
  /** All of them, in the order in which they count. */
  ordered: readonly EmergencyFile[];
  /** The ids of those the model held before. */
  heldBefore: ReadonlySet<string>;
  /** The ids of those it holds with them. */
  heldNow: Set<string>;
  refusals: Map<string, DomainException>;
}

/** The events of a merge, and what they claim. */
interface IMergedEvents {
  events: readonly ISiteEvent[];
  before: readonly IComponentClaim[];
  after: readonly IComponentClaim[];
}

/**
 * Adds the files of `emergency/` to the published model (F50, design part 1 §5.4): **the page is what `site.json` holds, plus
 * every file it does not hold yet.**
 *
 * @remarks
 * It is what the admin would publish once it has taken the same files in, as far as the public model tells enough. Pure:
 * the same source gives the same model, so any two command lines draw the same page. In which order the files came to the
 * page makes no difference.
 */
export class EmergencyMergeService {
  /**
   * @param emergencyEvents - puts files into an incident or a downtime.
   * @param standings - works out what follows from its updates.
   * @param figures - works out the uptime and the status of the page.
   * @param localTimes - cuts the 90 days.
   */
  constructor(
    private readonly emergencyEvents: EmergencyEventService,
    private readonly standings: EmergencyStandingService,
    private readonly figures: SiteFiguresService,
    private readonly localTimes: LocalTimeService,
  ) {}

  /**
   * Makes the page.
   *
   * @param source - the published model, the files, and the time.
   * @returns the model, and which files did not fit.
   */
  merge({ files, model, nowMs, storedIds }: IEmergencyMergeSource): IEmergencyMerge {
    const stored = new Set(storedIds);
    const heldBefore = new Set(model.emergencyIds);
    const componentIds = new Set(model.components.map(({ id }) => id));
    const mergeFiles: IMergeFiles = {
      ordered: orderEmergencyFiles(files),
      heldBefore,
      heldNow: new Set(model.emergencyIds.filter((id) => stored.has(id))),
      refusals: new Map(),
    };
    const merged = this.mergeEvents(model, mergeFiles, componentIds);
    const components = this.mergeComponents(model, mergeFiles, merged, componentIds);
    const added = mergeFiles.ordered.filter(
      ({ id }) => mergeFiles.heldNow.has(id) && !heldBefore.has(id),
    );
    // A time from a wrong clock must not move the 90 days.
    const publishedMs = isFarAhead(model.changedAtMs, nowMs) ? nowMs : model.changedAtMs;
    const changedAtMs = Math.max(publishedMs, ...added.map(readFileTime));
    const content = {
      ...model,
      ...{ changedAtMs, components, events: [...merged.events] },
      emergencyIds: [...mergeFiles.heldNow].sort(),
    };
    return {
      model: this.renew(content, Math.max(nowMs, changedAtMs)),
      isChanged: added.length > 0,
      refusals: mergeFiles.refusals,
    };
  }

  /** Puts the files about incidents and downtime into the events. */
  private mergeEvents(
    model: ISiteModel,
    files: IMergeFiles,
    componentIds: ReadonlySet<string>,
  ): IMergedEvents {
    const resolved = new Map<string, IResolvedSiteEvent>(
      model.events.map((event) => [
        event.id,
        { event, claims: this.standings.resolveClaims(event) },
      ]),
    );
    const before = listClaims(resolved);
    for (const [id, eventFiles] of Map.groupBy(files.ordered, ({ incidentId }) => incidentId)) {
      if (id === null || eventFiles.every((file) => files.heldBefore.has(file.id))) continue;
      const event = resolved.get(id)?.event ?? null;
      const record = event === null ? null : toEventRecord(event);
      const source = { record, files: eventFiles, componentIds, heldIds: files.heldBefore };
      const changed = this.mergeEvent(source, event, model.components, files);
      if (changed !== null) resolved.set(id, changed);
    }
    const events = [...resolved.values()].map(({ event }) => event);
    return { events, before, after: listClaims(resolved) };
  }

  /** Puts files into one event, and notes which it holds. @returns the event; `null` when nothing that is new fits. */
  private mergeEvent(
    source: IEmergencyEventSource,
    replaced: ISiteEvent | null,
    components: ISiteModel['components'],
    { heldBefore, heldNow, refusals }: IMergeFiles,
  ): IResolvedSiteEvent | null {
    const outcome = this.emergencyEvents.applyFiles(source);
    outcome.refusals.forEach((refusal, id) => refusals.set(id, refusal));
    const { heldIds, record } = outcome;
    const added = source.files.filter(({ id }) => heldIds.has(id) && !heldBefore.has(id));
    if (record === null || added.length === 0) return null;
    source.files.forEach(({ id }) => heldNow.delete(id));
    heldIds.forEach((id) => heldNow.add(id));
    const updatedAt = Math.max(record.updatedAt, ...added.map(readFileTime));
    return this.standings.resolveEvent({ ...record, updatedAt }, components, replaced);
  }

  /** Works out what the components show, with the files about themselves. */
  private mergeComponents(
    { components }: ISiteModel,
    { heldBefore, heldNow, ordered, refusals }: IMergeFiles,
    claims: IMergedEvents,
    componentIds: ReadonlySet<string>,
  ): ISiteModel['components'] {
    const own = ordered.filter(({ id, incidentId }) => incidentId === null && !heldBefore.has(id));
    const refused = refuseUnknownComponents(own, componentIds);
    refused.forEach((refusal, id) => refusals.set(id, refusal));
    own.filter(({ id }) => !refused.has(id)).forEach(({ id }) => heldNow.add(id));
    return components.map((component) => applyToComponent(component, ordered, heldBefore, claims));
  }

  /** Brings what depends on the time up to it: the 90 days, their uptime, and which events are still in the model. */
  private renew(model: ISiteModel, nowMs: number): ISiteModel {
    const days = this.localTimes.cutLatestDays(uptimeDayCount, nowMs, model.page.timeZone);
    const window = toSiteWindow(days);
    const spans = model.components.flatMap(({ id: componentId, shownStatus, uptime }) => {
      // Of a component whose uptime is not shown, the page tells the present status only.
      const now = [{ status: shownStatus, startedAtMs: nowMs, endedAtMs: null }];
      return (uptime?.spans ?? now)
        .filter(({ endedAtMs }) => endedAtMs === null || endedAtMs > window.startMs)
        .map((span) => ({ ...span, componentId }));
    });
    const importedDays = model.components.flatMap(({ id: componentId, uptime }) =>
      (uptime?.importedDays ?? []).flatMap((imported) =>
        cutImportedDays(imported, window).map((kept) => ({ ...kept, componentId })),
      ),
    );
    const rows = {
      components: model.components.map(({ id, startDate }) => ({
        id,
        startDate,
        archivedAtMs: null,
      })),
      ...{ spans, importedDays },
      linkedStates: model.linkedPages.map(({ state }) => state),
    };
    const spansById = Map.groupBy(spans, ({ componentId }) => componentId);
    const daysById = Map.groupBy(importedDays, ({ componentId }) => componentId);
    const { components: figures, overallStatus } = this.figures.workOutFigures(rows, days);
    return {
      ...model,
      ...{ days: { firstDay: window.firstDay, lastDay: window.lastDay }, overallStatus },
      components: model.components.map((component) => {
        const { runs = [], uptimePercent = null } = figures.get(component.id) ?? {};
        if (component.uptime === null) return component;
        const ownSpans = spansById.get(component.id) ?? [];
        const ownDays = daysById.get(component.id) ?? [];
        return {
          ...component,
          uptime: {
            ...{ uptimePercent, runs },
            spans: ownSpans.map(({ componentId: _, ...span }) => span),
            importedDays: ownDays.map(({ componentId: _, ...imported }) => imported),
          },
        };
      }),
      events: selectEvents(model.events, window),
    };
  }
}

/** @returns the part of an entry that is within the 90 days; none when no day of it is. */
function cutImportedDays(
  { day, dayCount = 1, ...downtime }: ISiteImportedDay,
  { firstDay, lastDay }: ISiteWindow,
): ISiteImportedDay[] {
  const startMs = Math.max(Date.parse(day), Date.parse(firstDay));
  const endMs = Math.min(Date.parse(day) + dayCount * dayMs, Date.parse(lastDay) + dayMs);
  const count = (endMs - startMs) / dayMs;
  if (count < 1) return [];
  const first = new Date(startMs).toISOString().slice(0, 10);
  return [{ day: first, ...downtime, ...(count === 1 ? {} : { dayCount: count }) }];
}

/** @returns what all events claim. */
function listClaims(events: ReadonlyMap<string, IResolvedSiteEvent>): IComponentClaim[] {
  return [...events.values()].flatMap(({ claims }) => claims);
}

/**
 * Selects the events a model holds, as `SiteRowsService` does: the open and planned ones, those that reach into the 90 days,
 * and the newest of all. The page of any other stays as it is.
 *
 * @returns the events, the newest start first.
 */
function selectEvents(events: readonly ISiteEvent[], { startMs }: ISiteWindow): ISiteEvent[] {
  return events
    .toSorted((one, other) => {
      const distanceMs = readPlannedStart(other) - readPlannedStart(one);
      return distanceMs === 0 ? Number(one.id > other.id) - Number(one.id < other.id) : distanceMs;
    })
    .filter((event, place) => {
      const lastMs = Math.max(event.startedAtMs, readPlannedStart(event), event.resolvedAtMs ?? 0);
      return !isEnded(event) || lastMs >= startMs || place < newestEventCount;
    });
}
