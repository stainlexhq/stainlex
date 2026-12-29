import { troubleStatuses } from '../constants/page-states.constant.js';
import { pageWords } from '../constants/page-words.constant.js';
import type { ComponentStatus } from '../enums/component-status.enum.js';
import { EventKind } from '../enums/event-kind.enum.js';
import type { ISiteComponent } from '../interfaces/i-site-component.js';
import type { ISiteEvent } from '../interfaces/i-site-event.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISiteUptimeRun } from '../interfaces/i-site-uptime-run.js';
import { toEventAddress } from './page-address.function.js';
import type { PageTimeService } from './page-time.service.js';
import { safeHtml, type SafeHtml } from './safe-html.function.js';

const words = pageWords.parts;

/** How many parts one incident or one day names; a page with 1,100 parts must stay small when all fail. */
const namedParts = 3;

/**
 * Says in words what the bars show, with links to the incidents (F50 look §7). A bar is too thin to press, and one cannot
 * be read by everybody.
 */
export class TroubleDaysService {
  /** @param time - counts and writes days. */
  constructor(private readonly time: PageTimeService) {}

  /**
   * @param model - the public model.
   * @param components - the parts whose bars the page shows.
   * @returns a line for each day with trouble, the newest first, then the days without information.
   */
  listDays(model: ISiteModel, components: readonly ISiteComponent[]): SafeHtml[] {
    const incidents = model.events.filter(({ kind }) => kind === EventKind.incident);
    const partsByDay = this.groupByDay(components);
    const lines = [...partsByDay.keys()]
      .sort()
      .reverse()
      .map((day) => {
        const parts = partsByDay.get(day) ?? new Map<ISiteComponent, ComponentStatus>();
        const label = day === model.days.lastDay ? words.today : this.time.formatLongDay(day);
        return safeHtml`<li>${label}: ${this.renderDay(day, parts, incidents, model)}</li>\n`;
      });
    return [...lines, ...this.listUnknownDays(model, components)];
  }

  /** @returns for each day the parts that had trouble on it, in the page's order, with the worst they had. */
  private groupByDay(
    components: readonly ISiteComponent[],
  ): ReadonlyMap<string, ReadonlyMap<ISiteComponent, ComponentStatus>> {
    const partsByDay = new Map<string, Map<ISiteComponent, ComponentStatus>>();
    for (const component of components) {
      for (const [day, status] of this.listTroubleDays(component)) {
        const parts = partsByDay.get(day) ?? new Map<ISiteComponent, ComponentStatus>();
        partsByDay.set(day, parts.set(component, status));
      }
    }
    return partsByDay;
  }

  /** @returns each day on which a part had trouble, with the worst it had. */
  private listTroubleDays({ uptime }: ISiteComponent): Array<[string, ComponentStatus]> {
    return (uptime?.runs ?? []).flatMap(({ firstDay, dayCount, status }) =>
      status === null || !troubleStatuses.includes(status)
        ? []
        : Array.from({ length: dayCount }, (_, index): [string, ComponentStatus] => [
            this.time.addDays(firstDay, index),
            status,
          ]),
    );
  }

  /** @returns the day's parts, those of one incident together and linked to it. */
  private renderDay(
    day: string,
    parts: ReadonlyMap<ISiteComponent, ComponentStatus>,
    incidents: readonly ISiteEvent[],
    { page }: ISiteModel,
  ): SafeHtml {
    const incidentsOfDay = incidents.filter((incident) =>
      this.isOpenOn(incident, day, page.timeZone),
    );
    const textsByIncident = new Map<ISiteEvent | null, string[]>();
    for (const [{ id, name }, status] of parts) {
      const incident =
        incidentsOfDay.find((one) =>
          one.components.some(({ componentId }) => componentId === id),
        ) ?? null;
      const texts = textsByIncident.get(incident) ?? [];
      texts.push(words.partOnDay(name, pageWords.statuses[status].inSentence));
      textsByIncident.set(incident, texts);
    }
    const groups = [...textsByIncident].map(([incident, texts], index) => {
      const text = joinNames(texts, '; ');
      const group =
        incident === null
          ? safeHtml`${text}`
          : safeHtml`<a href="${toEventAddress(page, incident.id)}">${text}</a>`;
      return index === 0 ? group : safeHtml`; ${group}`;
    });
    return safeHtml`${groups}`;
  }

  /** @returns whether an incident was open at any time of a day. */
  private isOpenOn(incident: ISiteEvent, day: string, timeZone: string): boolean {
    const { resolvedAtMs, startedAtMs } = incident;
    const hasBegun = this.time.toDay(startedAtMs, timeZone) <= day;
    return hasBegun && (resolvedAtMs === null || this.time.toDay(resolvedAtMs, timeZone) >= day);
  }

  /** @returns a line for each stretch of days without information, with the parts it is about. */
  private listUnknownDays({ days }: ISiteModel, components: readonly ISiteComponent[]): SafeHtml[] {
    const namesByStretch = new Map<string, string[]>();
    for (const { name, uptime } of components) {
      for (const run of uptime?.runs ?? []) {
        if (run.status !== null) continue;
        const stretch = this.describeStretch(run, days.firstDay, days.lastDay);
        namesByStretch.set(stretch, [...(namesByStretch.get(stretch) ?? []), name]);
      }
    }
    return [...namesByStretch].map(
      ([stretch, names]) =>
        safeHtml`<li>${stretch}: ${words.noInformationAbout(joinNames(names, ', '))}</li>\n`,
    );
  }

  /** @returns `Before 1 November`, `3 November` or `3 November to 5 November`. */
  private describeStretch(
    { firstDay, dayCount }: ISiteUptimeRun,
    firstBarDay: string,
    lastBarDay: string,
  ): string {
    const lastDay = this.time.addDays(firstDay, dayCount - 1);
    if (firstDay === firstBarDay) {
      return lastDay === lastBarDay
        ? words.lastDays
        : words.before(this.time.formatLongDay(this.time.addDays(lastDay, 1)));
    }
    const first = this.time.formatLongDay(firstDay);
    return dayCount === 1
      ? first
      : pageWords.events.window(first, this.time.formatLongDay(lastDay));
  }
}

/** @returns the first names, and how many more there are. */
function joinNames(names: readonly string[], separator: string): string {
  const more = names.length > namedParts ? words.andMore(names.length - namedParts) : '';
  return `${names.slice(0, namedParts).join(separator)}${more}`;
}
