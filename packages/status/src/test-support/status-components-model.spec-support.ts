import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IShownSpan } from './status-components-fixture.spec-support.js';

/** How bad each status is, written out here so that a wrong order in the package is noticed. */
const badness: Record<`${ComponentStatus}`, number> = {
  operational: 0,
  under_maintenance: 1,
  degraded_performance: 2,
  partial_outage: 3,
  major_outage: 4,
};

/** A status by hand: it holds from when it was set until it is changed. */
interface IModelHold {
  maker: string;
  componentId: string;
  status: ComponentStatus;
  fromMs: number;
  toMs: number;
}

/** One update of the model's incidents: what it says, and from when on. */
export interface IModelUpdate {
  atMs: number;
  isOpen: boolean;
  said: ReadonlyMap<string, ComponentStatus>;
}

/** An incident of the model. */
export interface IModelIncident {
  startedAt: number;
  updates: IModelUpdate[];
  /** When it was deleted, for each component; its record stays until then. */
  deletedAt: Map<string, number> | null;
}

/**
 * What the components should show (F50, design part 1 §4.3, part 2 §8.4), the slow way: the random sequences compare the
 * database with it. For every moment at which anything happened it asks everything what it claimed then. It shares nothing
 * with the package's own rule.
 */
export class ComponentModel {
  /** The status set by hand of each component. */
  readonly ownStatuses = new Map<string, ComponentStatus>();

  /** The components that are archived. */
  readonly archivedIds = new Set<string>();

  /** The incidents, deleted ones included, and the downtime that has begun. */
  readonly incidents = new Map<string, IModelIncident>();

  private readonly startDates = new Map<string, string>();

  private readonly holds: IModelHold[] = [];

  /** Adds a component; {@link settle} then adds what is claimed for it now. */
  addComponent(id: string, ownStatus: ComponentStatus, startDate: string | null): void {
    this.ownStatuses.set(id, ownStatus);
    if (startDate === null) return;
    // With a start date in the past it worked from that day until now.
    this.startDates.set(id, startDate);
    this.holdOperational(id, Date.parse(startDate), Infinity);
  }

  /** Lets a component count from another day; says whether that hides no outage and so is allowed. */
  moveStartDate(id: string, startDate: string): boolean {
    if (this.startDates.get(id) === startDate) return true;
    const startMs = Date.parse(startDate);
    const outages = this.listSpans()
      .get(id)
      ?.filter(({ status }) => badness[status] >= badness.partial_outage);
    if (outages?.some(({ startedAt }) => startedAt < startMs) === true) return false;
    this.startDates.set(id, startDate);
    const byHand = this.holds.filter(({ maker, componentId }) => {
      return maker === 'hand' && componentId === id;
    });
    const firstMs = Math.min(...byHand.map(({ fromMs }) => fromMs));
    if (startMs < firstMs) this.holdOperational(id, startMs, firstMs);
    return true;
  }

  /** Marks an incident as deleted, or forgets one that was over before it was on the page. */
  deleteIncident(id: string, atMs: number): void {
    const incident = this.incidents.get(id);
    if (incident === undefined) return;
    if (!incident.updates.some(({ isOpen }) => isOpen)) {
      this.incidents.delete(id);
      return;
    }
    const deletedAt = new Map<string, number>();
    for (const componentId of this.ownStatuses.keys()) {
      const settledMs = this.findSettledTime(componentId, atMs);
      const status = findClaimAt(incident, componentId, settledMs);
      deletedAt.set(componentId, settledMs);
      if (status === undefined) continue;
      // The claim ends here, which counts as a change even when it began at this very moment.
      this.holds.push({ maker: id, componentId, status, fromMs: settledMs, toMs: settledMs });
    }
    incident.deletedAt = deletedAt;
  }

  /** Records what is claimed by hand from a moment on. */
  settle(atMs: number): void {
    for (const [componentId, ownStatus] of this.ownStatuses) {
      this.settleComponent(componentId, new Map([['hand', ownStatus]]), atMs);
    }
  }

  /** @returns what each component showed, without spans that took no time and with equal neighbours as one. */
  listSpans(): Map<string, IShownSpan[]> {
    return new Map(
      [...this.ownStatuses.keys()].map((id) => {
        const moments = this.listMoments(id);
        const spans = moments.flatMap((startedAt, index) => {
          const status = this.findWorstAt(id, startedAt);
          // Nobody claimed anything, so nothing is known.
          return status === undefined
            ? []
            : [{ status, startedAt, endedAt: moments[index + 1] ?? null }];
        });
        return [id, joinSpans(spans)];
      }),
    );
  }

  /** Notes that a component worked for a time before anybody set a status. */
  private holdOperational(componentId: string, fromMs: number, toMs: number): void {
    const status = ComponentStatus.operational;
    this.holds.push({ maker: 'hand', componentId, status, fromMs, toMs });
  }

  /** Ends what is no longer claimed for a component, and starts what is new. */
  private settleComponent(
    componentId: string,
    wanted: ReadonlyMap<string, ComponentStatus>,
    atMs: number,
  ): void {
    const settledMs = this.findSettledTime(componentId, atMs);
    const open = this.holds.filter(
      (hold) => hold.componentId === componentId && hold.toMs === Infinity,
    );
    for (const hold of open) {
      if (wanted.get(hold.maker) !== hold.status) hold.toMs = settledMs;
    }
    for (const [maker, status] of wanted) {
      const isHeld = open.some((hold) => hold.maker === maker && hold.toMs === Infinity);
      if (!isHeld) {
        this.holds.push({ maker, componentId, status, fromMs: settledMs, toMs: Infinity });
      }
    }
  }

  /** @returns the moment, or the last one something changed for the component, if a clock was ahead then. */
  private findSettledTime(componentId: string, atMs: number): number {
    return Math.max(atMs, ...this.listMoments(componentId));
  }

  /** @returns every moment at which a claim for the component started or ended, in order. */
  private listMoments(componentId: string): number[] {
    const holdTimes = this.holds
      .filter((hold) => hold.componentId === componentId)
      .flatMap(({ fromMs, toMs }) => [fromMs, toMs]);
    const incidentTimes = [...this.incidents.values()].flatMap((incident) =>
      listChanges(incident, componentId),
    );
    const times = new Set([...holdTimes, ...incidentTimes]);
    return [...times].filter(Number.isFinite).sort((a, b) => a - b);
  }

  /** @returns the worst status anything claimed for a component at a moment. */
  private findWorstAt(componentId: string, atMs: number): ComponentStatus | undefined {
    const held = this.holds
      .filter((hold) => hold.componentId === componentId && hold.fromMs <= atMs && atMs < hold.toMs)
      .map(({ status }) => status);
    const claimed = [...this.incidents.values()].map((incident) =>
      findClaimAt(incident, componentId, atMs),
    );
    return [...held, ...claimed]
      .filter((status) => status !== undefined)
      .sort((a, b) => badness[b] - badness[a])[0];
  }
}

/** @returns the moments at which what an incident claims for a component changed. */
function listChanges(incident: IModelIncident, componentId: string): number[] {
  const deletedAt = findDeletedTime(incident, componentId);
  const times = [incident.startedAt, ...incident.updates.map(({ atMs }) => atMs), deletedAt];
  const changes: number[] = [];
  let present: ComponentStatus | undefined;
  for (const time of [...new Set(times)].filter(Number.isFinite).sort((a, b) => a - b)) {
    const status = findClaimAt(incident, componentId, time);
    if (status !== present) changes.push(time);
    present = status;
  }
  return changes;
}

/** @returns when an incident's claims for a component ended because it was deleted; never, while it is there. */
function findDeletedTime({ deletedAt }: IModelIncident, componentId: string): number {
  return deletedAt?.get(componentId) ?? Infinity;
}

/** @returns what an incident claimed for a component at a moment, by reading its updates up to that moment. */
function findClaimAt(
  incident: IModelIncident,
  componentId: string,
  atMs: number,
): ComponentStatus | undefined {
  const { startedAt, updates } = incident;
  if (atMs < startedAt || atMs >= findDeletedTime(incident, componentId)) return undefined;
  const passed = updates.filter((update) => update.atMs <= atMs);
  const present = passed.at(-1);
  // Before the first update it claims what that one says, and so does a past incident until its end.
  if (present === undefined) return updates[0]?.said.get(componentId);
  if (!present.isOpen) return undefined;
  return passed.findLast(({ said }) => said.has(componentId))?.said.get(componentId);
}

/** Leaves out the spans that took no time, and makes one of two neighbours with the same status. */
export function joinSpans(spans: readonly IShownSpan[]): IShownSpan[] {
  const joined: IShownSpan[] = [];
  for (const span of spans.filter(({ startedAt, endedAt }) => startedAt !== endedAt)) {
    const last = joined.at(-1);
    if (last?.status === span.status && last.endedAt === span.startedAt)
      last.endedAt = span.endedAt;
    else joined.push({ ...span });
  }
  return joined;
}
