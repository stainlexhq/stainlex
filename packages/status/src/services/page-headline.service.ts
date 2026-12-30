import {
  impactsFromWorst,
  stateByStatus,
  troubleStatuses,
} from '../constants/page-states.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import { IncidentImpact } from '../enums/incident-impact.enum.js';
import type { INamedState } from '../interfaces/i-named-state.js';
import type { IPageEvents } from '../interfaces/i-page-events.js';
import type { IPageFact } from '../interfaces/i-page-fact.js';
import type { IPageHeadline } from '../interfaces/i-page-headline.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { resolveIncidentTone } from './event-state.function.js';
import { joinSentences, listStates, toFigure } from './headline-parts.function.js';
import type { HubHeadlineService } from './hub-headline.service.js';
import { isHub } from './is-hub.function.js';
import { summariseLinkedPages } from './linked-page-summary.function.js';
import { readEnd, readPlannedStart } from './page-events.service.js';
import { toServiceName } from './page-name.function.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';
import { listVisibleComponents } from './visible-components.function.js';

const words = pageWords.headline;

/**
 * Says in one sentence what is wrong, since when, and what is affected (F50 look §5).
 *
 * @remarks
 * Trouble goes before downtime. The part named first has the worst state; between equals, the first on the page. A page
 * that has only a list of other status pages speaks about those (hub design H6). On any other page they never change the
 * headline: the line under it names the one in trouble.
 */
export class PageHeadlineService {
  /**
   * @param time - writes days and times.
   * @param listed - says how the listed status pages are.
   */
  constructor(
    private readonly time: PageTimeService,
    private readonly listed: HubHeadlineService,
  ) {}

  /**
   * @param model - the public model.
   * @param events - its events by place.
   * @returns the headline, the line under it and the facts.
   */
  resolveHeadline(model: ISiteModel, events: IPageEvents): IPageHeadline {
    if (isHub(model)) return this.resolveHubHeadline(model, events);
    const headline = this.resolveOwnHeadline(model, events);
    return {
      ...headline,
      lede: joinSentences([headline.lede, this.listed.describeSupplier(model)]),
    };
  }

  /** A hub: its own open incident, then its list, and its own downtime only while the list has no news. */
  private resolveHubHeadline(model: ISiteModel, events: IPageEvents): IPageHeadline {
    const [incident] = events.openIncidents;
    if (incident !== undefined) return this.describeIncident(model, events, incident);
    const { failing, inWork, silent } = summariseLinkedPages(model.linkedPages);
    const hasNews = failing.length + inWork.length + silent.length > 0;
    return events.runningDowntime.length > 0 && !hasNews
      ? this.describeDowntime(model, events, [])
      : this.listed.resolveHeadline(model);
  }

  /** What the page's own parts and events say. */
  private resolveOwnHeadline(model: ISiteModel, events: IPageEvents): IPageHeadline {
    const parts = listVisibleComponents(model.components);
    const failing = troubleStatuses.flatMap((status) => pickByStatus(parts, status));
    const [worst] = failing;
    if (worst !== undefined)
      return this.describeTrouble(model, events, [worst, ...failing.slice(1)]);
    const [incident] = events.openIncidents;
    if (incident !== undefined) return this.describeIncident(model, events, incident);
    const inWork = pickByStatus(parts, ComponentStatus.underMaintenance);
    if (inWork.length > 0 || events.runningDowntime.length > 0) {
      return this.describeDowntime(model, events, inWork);
    }
    return this.describeGoodDay(model, events, parts.length);
  }

  /** The parts that fail. */
  private describeTrouble(
    model: ISiteModel,
    events: IPageEvents,
    failing: readonly [ISiteComponent, ...ISiteComponent[]],
  ): IPageHeadline {
    const [{ name, shownStatus }] = failing;
    const parts = listVisibleComponents(model.components);
    const unwell = [...failing, ...pickByStatus(parts, ComponentStatus.underMaintenance)];
    const isOnlyOne = failing.length === 1;
    return {
      state: stateByStatus[shownStatus],
      before: isOnlyOne
        ? words.isInState(name)
        : describeSeveral(name, failing.length, parts.length),
      highlighted: isOnlyOne ? pageWords.statuses[shownStatus].inSentence : words.affected,
      after: '',
      lede: joinSentences([
        ...(unwell.length === 1 ? [] : listStates(unwell.map(toNamedState))),
        describeOthers(parts),
      ]),
      facts: this.listIncidentFacts(model, events.openIncidents),
    };
  }

  /** An open incident while no part fails: its name says the most. */
  private describeIncident(
    model: ISiteModel,
    events: IPageEvents,
    incident: ISiteEvent,
  ): IPageHeadline {
    return {
      state: resolveIncidentTone(incident),
      before: incident.name,
      highlighted: '',
      after: '',
      lede: joinSentences([this.describeRest(model)]),
      facts: this.listIncidentFacts(model, events.openIncidents),
    };
  }

  /** Downtime that runs, or a part somebody put under maintenance by hand. */
  private describeDowntime(
    model: ISiteModel,
    { runningDowntime }: IPageEvents,
    inWork: readonly ISiteComponent[],
  ): IPageHeadline {
    const { days, page } = model;
    const end = findLastEnd(runningDowntime);
    const until =
      end === null ? null : words.workUntil(this.time.formatEnd(end, page.timeZone, days.lastDay));
    const firstName = inWork[0]?.name ?? runningDowntime[0]?.name ?? '';
    return {
      state: 'maintenance',
      before: '',
      highlighted: words.plannedMaintenance,
      after: describePlanned(firstName, inWork.length - 1),
      lede: joinSentences([until, this.describeRest(model)]),
      facts: this.listDowntimeFacts(model, runningDowntime),
    };
  }

  /** What the headline does not name: the parts that work, or on a hub how the listed pages are. */
  private describeRest(model: ISiteModel): SafeHtml | string | null {
    return isHub(model)
      ? this.listed.describeList(model)
      : describeOthers(listVisibleComponents(model.components));
  }

  /** When the running downtime began and when the last of it ends. */
  private listDowntimeFacts(
    { days, page }: ISiteModel,
    downtime: readonly ISiteEvent[],
  ): IPageFact[] {
    if (downtime.length === 0) return [];
    const toMoment = (moment: number): string =>
      this.time.formatMoment(moment, page.timeZone, days.lastDay);
    const start = Math.min(...downtime.map(({ startedAtMs }) => startedAtMs));
    const end = findLastEnd(downtime);
    return [
      toFigure(words.started, toMoment(start)),
      ...(end === null ? [] : [toFigure(words.ends, toMoment(end))]),
    ];
  }

  /** A page on which everything works. */
  private describeGoodDay(
    model: ISiteModel,
    events: IPageEvents,
    partCount: number,
  ): IPageHeadline {
    const lastTrouble = this.findLastTroubleDay(model);
    const [next] = [...events.soonDowntime, ...events.laterDowntime];
    const nextDay =
      next === undefined ? null : this.time.toDay(readPlannedStart(next), model.page.timeZone);
    const toDayFigure = (label: string, day: string): IPageFact =>
      toFigure(label, this.time.formatShortDay(day));
    return {
      state: 'ok',
      before: words.allSystems,
      highlighted: words.operational,
      after: '',
      lede:
        partCount === 0
          ? null
          : safeHtml`${words.allWorking(partCount, toServiceName(model.page.name))}`,
      facts: [
        ...(lastTrouble === null ? [] : [toDayFigure(words.lastTrouble, lastTrouble)]),
        ...(nextDay === null ? [] : [toDayFigure(words.nextMaintenance, nextDay)]),
      ],
    };
  }

  /** When the open incidents began, what was said last, and the worst impact. */
  private listIncidentFacts(
    { page, days }: ISiteModel,
    incidents: readonly ISiteEvent[],
  ): IPageFact[] {
    if (incidents.length === 0) return [];
    const toMoment = (moment: number): string =>
      this.time.formatMoment(moment, page.timeZone, days.lastDay);
    const updates = incidents.flatMap((incident) => incident.updates);
    const impact = impactsFromWorst.find((one) => incidents.some((event) => event.impact === one));
    const facts = [
      toFigure(words.started, toMoment(Math.min(...incidents.map((event) => event.startedAtMs)))),
    ];
    if (updates.length > 0) {
      const newest = Math.max(...updates.map((update) => update.displayAtMs));
      facts.push(toFigure(words.lastUpdate, toMoment(newest)));
    }
    if (impact !== undefined && impact !== IncidentImpact.none) {
      facts.push({ label: words.impact, value: pageWords.impacts[impact], isFigure: false });
    }
    return facts;
  }

  /** @returns the newest day of the bars with an incident or a failing part; `null` when there was none. */
  private findLastTroubleDay({ events, components, days, page }: ISiteModel): string | null {
    const incidentDays = events
      .filter(({ kind }) => kind === EventKind.incident)
      .map((event) => this.time.toDay(readEnd(event), page.timeZone))
      .filter((day) => day >= days.firstDay);
    const failingDays = listVisibleComponents(components)
      .flatMap(({ uptime }) => uptime?.runs ?? [])
      .filter(({ status }) => status !== null && troubleStatuses.includes(status))
      .map(({ firstDay, dayCount }) => this.time.addDays(firstDay, dayCount - 1));
    return [...incidentDays, ...failingDays].sort().at(-1) ?? null;
  }
}

/** @returns when the last of the downtimes is planned to end; `null` when none says. */
function findLastEnd(downtime: readonly ISiteEvent[]): number | null {
  const ends = downtime.flatMap(({ scheduledUntilMs }) => scheduledUntilMs ?? []);
  return ends.length === 0 ? null : Math.max(...ends);
}

/** @returns the parts that show a status, in the page's order. */
function pickByStatus(parts: readonly ISiteComponent[], status: ComponentStatus): ISiteComponent[] {
  return parts.filter(({ shownStatus }) => shownStatus === status);
}

/** @returns the start of the headline for two failing parts or more. */
function describeSeveral(firstName: string, failingCount: number, partCount: number): string {
  if (failingCount === 2) return words.twoAre(firstName);
  return failingCount === partCount
    ? words.allAre(partCount)
    : words.severalAre(firstName, failingCount - 1);
}

/** @returns what stands after "Planned maintenance". */
function describePlanned(firstName: string, otherCount: number): string {
  if (otherCount <= 0) return words.plannedFor(firstName);
  return otherCount === 1
    ? words.plannedForTwo(firstName)
    : words.plannedForSeveral(firstName, otherCount);
}

/** @returns a part as the line under the headline names it. */
function toNamedState({ name, shownStatus }: ISiteComponent): INamedState {
  return { name, inSentence: pageWords.statuses[shownStatus].inSentence };
}

/** @returns the sentence about the parts that work; `null` when none does. */
function describeOthers(parts: readonly ISiteComponent[]): string | null {
  const workingCount = pickByStatus(parts, ComponentStatus.operational).length;
  if (workingCount === 0) return null;
  return workingCount === parts.length
    ? words.allPartsWorking(workingCount)
    : words.othersWorking(workingCount);
}
