import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { DowntimeService } from '../services/downtime.service.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import type { ComponentModel, IModelUpdate } from './status-components-model.spec-support.js';
import type { ISequenceTools } from './status-incidents-sequences.spec-support.js';

/** How far a time lies from another: nothing, a moment, some minutes, and longer than any component has existed. */
const distancesMs = [0, 1, 300_000, 3_600_000, 40 * 86_400_000];

/** A downtime that is not over, as the test knows it. */
interface IKnownDowntime {
  componentIds: readonly string[];
  hasBegun: boolean;
  isReleasingComponents: boolean;
  /** The time of its last update. */
  lastMs: number;
}

/**
 * Makes random changes to planned downtime through its service, and the same ones in the model (F50, task 1726). To the
 * model, a downtime is an incident that starts when the downtime begins.
 */
export class RandomDowntimes {
  private readonly known = new Map<string, IKnownDowntime>();

  /**
   * @param model - the sequence's model.
   * @param tools - the sequence's dice and its story.
   */
  constructor(
    private readonly model: ComponentModel,
    private readonly tools: ISequenceTools,
  ) {}

  /** @returns the steps to choose from, for one of the servers at its present time. */
  listSteps(service: DowntimeService, nowMs: number): Array<() => Promise<void>> {
    return [
      (): Promise<void> => this.plan(service, nowMs),
      (): Promise<void> => this.plan(service, nowMs),
      (): Promise<void> => this.openRunning(service, nowMs),
      (): Promise<void> => this.change(service),
      (): Promise<void> => this.start(service, nowMs),
      (): Promise<void> => this.start(service, nowMs),
      (): Promise<void> => this.finish(service, nowMs),
      (): Promise<void> => this.finish(service, nowMs),
      (): Promise<void> => this.cancel(service, nowMs),
    ];
  }

  /** Plans a downtime, which claims nothing yet. */
  private async plan(service: DowntimeService, nowMs: number): Promise<void> {
    const componentIds = this.chooseComponents();
    const scheduledFor = nowMs + this.tools.pick(distancesMs);
    const id = this.makeId('plan', String(scheduledFor), ...componentIds);
    await service.open(describeRequest(`plan ${id}`), {
      ...{ id, name: 'Upgrade', message: 'Planned work.', componentIds },
      ...{ scheduledFor, scheduledUntil: scheduledFor + 1000 },
    });
    const known = { componentIds, hasBegun: false, isReleasingComponents: true, lastMs: nowMs };
    this.known.set(id, known);
  }

  /** Records a downtime that is running already, perhaps since long ago. */
  private async openRunning(service: DowntimeService, nowMs: number): Promise<void> {
    const componentIds = this.chooseComponents();
    const scheduledFor = nowMs - this.tools.pick(distancesMs);
    const isReleasingComponents = this.tools.pick([true, false]);
    const words = ['running', String(scheduledFor), String(isReleasingComponents)];
    const id = this.makeId(...words, ...componentIds);
    await service.open(describeRequest(`running ${id}`), {
      ...{ id, name: 'Upgrade', message: 'It is running.', componentIds },
      ...{ scheduledFor, scheduledUntil: nowMs + 1000, state: IncidentState.inProgress },
      isReleasingComponents,
    });
    const known = { componentIds, hasBegun: true, isReleasingComponents, lastMs: nowMs };
    this.known.set(id, known);
    this.beginInModel(id, componentIds, scheduledFor);
  }

  /** Extends a downtime, and changes its components if it has not begun. */
  private async change(service: DowntimeService): Promise<void> {
    const [id, downtime] = this.pickKnown() ?? [];
    if (id === undefined || downtime === undefined) return;
    const { hasBegun } = downtime;
    const componentIds = hasBegun ? downtime.componentIds : this.chooseComponents();
    const request = describeRequest(this.tools.note('change', id, ...componentIds));
    await service.change(request, id, { componentIds, scheduledUntil: Date.UTC(2099, 0) });
    downtime.componentIds = componentIds;
  }

  /** Starts a planned downtime, now or late with an earlier time. */
  private async start(service: DowntimeService, nowMs: number): Promise<void> {
    const [id, downtime] = this.pickKnown(({ hasBegun }) => !hasBegun) ?? [];
    if (id === undefined || downtime === undefined) return;
    const startedAt = await this.move(service, [id, downtime], IncidentState.inProgress, nowMs);
    downtime.hasBegun = true;
    this.beginInModel(id, downtime.componentIds, startedAt);
  }

  /** Finishes a downtime that is running, now or late with an earlier time. */
  private async finish(service: DowntimeService, nowMs: number): Promise<void> {
    const known = this.pickKnown(({ hasBegun }) => hasBegun);
    if (known === undefined) return;
    await this.end(service, known, IncidentState.completed, nowMs);
    const [, { componentIds, isReleasingComponents }] = known;
    if (!isReleasingComponents) this.keepInModel(componentIds);
  }

  /** Cancels a downtime, planned or running. */
  private async cancel(service: DowntimeService, nowMs: number): Promise<void> {
    const known = this.pickKnown();
    if (known !== undefined) await this.end(service, known, IncidentState.cancelled, nowMs);
  }

  private async end(
    service: DowntimeService,
    known: readonly [string, IKnownDowntime],
    state: IncidentState,
    nowMs: number,
  ): Promise<void> {
    const [id] = known;
    const endedAt = await this.move(service, known, state, nowMs);
    this.model.incidents.get(id)?.updates.push({ atMs: endedAt, isOpen: false, said: new Map() });
    this.known.delete(id);
  }

  /** Moves a downtime to a state and gives the time from which that counts. */
  private async move(
    service: DowntimeService,
    [id, downtime]: readonly [string, IKnownDowntime],
    state: IncidentState,
    nowMs: number,
  ): Promise<number> {
    const lateMs = nowMs - this.tools.pick(distancesMs);
    const displayAt = lateMs >= downtime.lastMs ? lateMs : undefined;
    const request = describeRequest(this.tools.note(state, id, String(displayAt ?? 'now')));
    await service.update(request, id, { state, message: 'More is known.', displayAt });
    // Without a time it is now, or the last update's when that comes from a faster clock.
    downtime.lastMs = displayAt ?? Math.max(nowMs, downtime.lastMs);
    return downtime.lastMs;
  }

  /** Sets the components under maintenance by hand, unless a person said something worse, or they left the page. */
  private keepInModel(componentIds: readonly string[]): void {
    const { ownStatuses, archivedIds } = this.model;
    for (const id of componentIds) {
      const isWell = ownStatuses.get(id) === ComponentStatus.operational;
      if (isWell && !archivedIds.has(id)) ownStatuses.set(id, ComponentStatus.underMaintenance);
    }
  }

  private beginInModel(id: string, componentIds: readonly string[], startedAt: number): void {
    const said = new Map(componentIds.map((one) => [one, ComponentStatus.underMaintenance]));
    const update: IModelUpdate = { atMs: startedAt, isOpen: true, said };
    this.model.incidents.set(id, { startedAt, updates: [update], deletedAt: null });
  }

  /** @returns one of the downtimes that are not over and fit; `undefined` when there is none. */
  private pickKnown(
    isFitting: (downtime: IKnownDowntime) => boolean = (): boolean => true,
  ): [string, IKnownDowntime] | undefined {
    return this.tools.pick([...this.known].filter(([, downtime]) => isFitting(downtime)));
  }

  /** @returns up to two components, archived ones left out. */
  private chooseComponents(): string[] {
    const { ownStatuses, archivedIds } = this.model;
    const ids = [...ownStatuses.keys()].filter((id) => !archivedIds.has(id));
    const chosen = [this.tools.pick([...ids, undefined]), this.tools.pick([...ids, undefined])];
    return [...new Set(chosen.filter((id) => id !== undefined))];
  }

  /** Notes a step and makes an id from its number. */
  private makeId(...words: string[]): string {
    return `d${this.tools
      .note(...words)
      .replace('step ', '')
      .padStart(11, '0')}`;
  }
}
