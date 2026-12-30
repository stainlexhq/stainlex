import type { ComponentStatus } from '../enums/component-status.enum.js';

const minuteMs = 60_000;

/** The statuses, the worst first. */
const fromWorst = ['major_outage', 'partial_outage', 'degraded_performance', 'operational'];

/** What the checks say of a component in a test. */
export interface IModelSignal {
  state: string;
  failingSince: number | null;
  passingSince: number | null;
  /** How bad it is while it fails. */
  status: `${ComponentStatus}`;
}

/** An incident as the slow model has it. */
export interface IModelIncident {
  /** Its id in the database, once that is known. */
  id: string | null;
  state: string;
  /** Whether the monitor made it and nobody has changed it since. */
  isMonitors: boolean;
  startedAt: number;
  resolvedAt: number | null;
  lastUpdateAt: number;
  hasReturned: boolean;
  /** What it says of each component, by the component's place. */
  statuses: Map<number, string>;
}

/** Planned downtime as the slow model has it. */
export interface IModelDowntime {
  id: string;
  part: number;
  startedAt: number;
  plannedEnd: number;
  endedAt: number | null;
}

/**
 * The rule about drafts, told once more in the simplest way (F50, design part 2 §6.4): one component after the other, and
 * lists that are searched from end to end. It keeps everything in memory and shares nothing with the services.
 */
export class DraftModel {
  readonly incidents: IModelIncident[] = [];

  readonly downtimes: IModelDowntime[] = [];

  /** The components whose failure a person waved away. */
  readonly dismissed = new Set<number>();

  /** The incident each component's signal belongs to. */
  readonly links = new Map<number, IModelIncident>();

  /** @param signals - what the checks say, by the components' places; the test changes it. */
  constructor(readonly signals: readonly IModelSignal[]) {}

  /** @returns whether an incident is on the page and not over. */
  isOpen({ state }: IModelIncident): boolean {
    return ['investigating', 'identified', 'monitoring'].includes(state);
  }

  /** @returns the open incidents and drafts that name a component. */
  listCovering(part: number): IModelIncident[] {
    return this.incidents.filter(
      (one) => (one.state === 'draft' || this.isOpen(one)) && one.statuses.has(part),
    );
  }

  /** Does at a moment what the monitor does then. */
  follow(nowMs: number): void {
    this.linkCovered();
    const returned = new Map<IModelIncident, number>();
    const uncovered = this.signals
      .map((_signal, part) => part)
      .filter((part) => this.needsDraft(part, nowMs))
      .map((part) => ({ part, startMs: this.findStart(part, nowMs) }))
      .sort((left, right) => left.startMs - right.startMs);
    const touched = new Set<IModelIncident>();
    const homes = new Map(
      uncovered.map(({ part, startMs }) => [part, this.bringBack(part, startMs, returned, nowMs)]),
    );
    const isBack = ({ part }: { part: number }): boolean => homes.get(part) !== null;
    const inOrder = [
      ...uncovered.filter(isBack),
      ...uncovered.filter((failure) => !isBack(failure)),
    ];
    for (const { part, startMs } of inOrder) {
      const home = homes.get(part) ?? this.findHome(part, startMs, returned);
      home.statuses.set(part, this.signals[part]?.status ?? '');
      home.startedAt = Math.min(home.startedAt, startMs);
      touched.add(home);
    }
    for (const incident of this.incidents.filter((one) => this.isOwnDraft(one))) {
      this.refresh(incident, touched.has(incident), nowMs);
    }
  }

  private isOwnDraft({ state, isMonitors }: IModelIncident): boolean {
    return state === 'draft' && isMonitors;
  }

  private linkCovered(): void {
    this.signals.forEach(({ state }, part) => {
      const covering = this.listCovering(part);
      const link = this.links.get(part);
      const isLinked = link !== undefined && covering.includes(link);
      if (state === 'failing' && covering[0] !== undefined && !isLinked) {
        this.links.set(part, covering[0]);
      }
    });
  }

  private needsDraft(part: number, nowMs: number): boolean {
    if (this.signals[part]?.state !== 'failing' || this.dismissed.has(part)) return false;
    if (this.listCovering(part).length > 0) return false;
    return this.listDowntimeEnds(part, nowMs).every((endMs) => nowMs >= endMs + 5 * minuteMs);
  }

  /** @returns when the downtime of a component ended or is to end, of what has begun. */
  private listDowntimeEnds(part: number, nowMs: number): number[] {
    return this.downtimes
      .filter((downtime) => downtime.part === part && downtime.startedAt <= nowMs)
      .map(({ startedAt, plannedEnd, endedAt }) => ({ startedAt, endMs: endedAt ?? plannedEnd }))
      .filter(({ startedAt, endMs }) => endMs > startedAt)
      .map(({ endMs }) => endMs);
  }

  private findStart(part: number, nowMs: number): number {
    const link = this.links.get(part);
    const lastEndMs = link?.state === 'resolved' ? (link.resolvedAt ?? 0) : 0;
    const firstFailureMs = this.signals[part]?.failingSince ?? nowMs;
    const ends = this.listDowntimeEnds(part, nowMs);
    return Math.min(nowMs, Math.max(firstFailureMs, lastEndMs, ...ends));
  }

  /** @returns the draft that a component comes back to, which waits again then; `null` when there is none. */
  private bringBack(
    part: number,
    startMs: number,
    returned: Map<IModelIncident, number>,
    nowMs: number,
  ): IModelIncident | null {
    const back = [...returned.keys()].find(({ statuses }) => statuses.has(part));
    if (back !== undefined) return back;
    const isRecent = (endMs: number | null): boolean => nowMs - (endMs ?? 0) <= 30 * minuteMs;
    const incident = this.incidents
      .filter(({ state, isMonitors }) => state === 'withdrawn' && isMonitors)
      .find(({ resolvedAt, statuses }) => isRecent(resolvedAt) && statuses.has(part));
    if (incident === undefined) return null;
    Object.assign(incident, { state: 'draft', resolvedAt: null, hasReturned: true });
    incident.lastUpdateAt = nowMs;
    for (const one of incident.statuses.keys()) incident.statuses.set(one, 'operational');
    returned.set(incident, startMs);
    return incident;
  }

  /** @returns the draft that a failure joins, or a new one. */
  private findHome(
    part: number,
    startMs: number,
    returned: ReadonlyMap<IModelIncident, number>,
  ): IModelIncident {
    const close = this.incidents
      .filter((one) => this.isOwnDraft(one))
      .map((incident) => ({
        incident,
        distance: Math.abs(startMs - (returned.get(incident) ?? this.findReason(incident, part))),
      }))
      .filter(({ distance }) => distance <= 10 * minuteMs)
      .sort((left, right) => left.incident.startedAt - right.incident.startedAt)
      .sort((left, right) => left.distance - right.distance)[0];
    return close?.incident ?? this.openDraft(startMs);
  }

  /** When the failures began that a draft is about now, the component that asks left out. */
  private findReason({ statuses, startedAt, hasReturned }: IModelIncident, part: number): number {
    const starts = [...statuses.keys()]
      .filter((one) => one !== part && this.signals[one]?.state !== 'passing')
      .flatMap((one) => this.signals[one]?.failingSince ?? []);
    return hasReturned && starts.length > 0 ? Math.min(...starts) : startedAt;
  }

  private openDraft(startMs: number): IModelIncident {
    const incident: IModelIncident = {
      ...{ id: null, state: 'draft', isMonitors: true, startedAt: startMs, resolvedAt: null },
      ...{ lastUpdateAt: startMs, hasReturned: false, statuses: new Map() },
    };
    this.incidents.push(incident);
    return incident;
  }

  /** Makes a draft say what the checks say, or withdraws it. */
  private refresh(incident: IModelIncident, isChanged: boolean, nowMs: number): void {
    const statuses = new Map(
      [...incident.statuses].map(([part, said]) => [part, this.describe(part, said)]),
    );
    if ([...statuses.values()].every((status) => status === 'operational')) {
      this.withdraw(incident, nowMs);
      return;
    }
    const isSaidAnew = [...statuses].some(([part, status]) => {
      return incident.statuses.get(part) !== status;
    });
    if (!isChanged && !isSaidAnew) return;
    incident.statuses = statuses;
    if (incident.id !== null) incident.lastUpdateAt = nowMs;
    for (const part of statuses.keys()) this.links.set(part, incident);
  }

  /** @returns what a draft says of a component after it said something else: the worse of two while it fails. */
  private describe(part: number, said: string): string {
    const signal = this.signals[part];
    if (signal?.state === 'passing') return 'operational';
    if (signal?.state !== 'failing') return said;
    return fromWorst.find((status) => status === signal.status || status === said) ?? said;
  }

  /** Withdraws a draft. It goes on saying what was wrong, for whoever publishes it as a past incident. */
  private withdraw(incident: IModelIncident, nowMs: number): void {
    const ends = [...incident.statuses.keys()].flatMap(
      (part) => this.signals[part]?.passingSince ?? [],
    );
    const endMs = Math.max(incident.lastUpdateAt, ...(ends.length === 0 ? [nowMs] : ends));
    const resolvedAt = Math.min(nowMs, endMs);
    Object.assign(incident, { state: 'withdrawn', resolvedAt, lastUpdateAt: resolvedAt });
  }
}
