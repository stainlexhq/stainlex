import { ChangeActorKind } from '../enums/change-actor-kind.enum.js';
import { ComponentStatus } from '../enums/component-status.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import type { IClaimedStatus } from '../interfaces/i-claimed-status.js';
import type { IncidentService } from '../services/incident.service.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import type {
  ComponentModel,
  IModelIncident,
  IModelUpdate,
} from './status-components-model.spec-support.js';

const openStates = [
  IncidentState.investigating,
  IncidentState.identified,
  IncidentState.monitoring,
];

/** How long before now a time may lie: nothing, a moment, an hour, and longer than any component has existed. */
const agesMs = [0, 1, 4000, 3_600_000, 90_000_000, 40 * 86_400_000];

/** What the incidents need from the sequence they are part of. */
interface ISequenceTools {
  pick<TItem>(items: readonly TItem[]): TItem;
  note(...words: string[]): string;
}

/** An incident that is on the page or was drafted, with the ids of its updates in the model's order. */
interface IKnownIncident {
  model: IModelIncident;
  updateIds: string[];
  /** What a draft says of its components; `null` once it is published. */
  draft: ReadonlyMap<string, ComponentStatus> | null;
}

/** Makes random changes to incidents through their service, and the same ones in the model (F50, task 1725). */
export class RandomIncidents {
  private readonly known = new Map<string, IKnownIncident>();

  /**
   * @param model - the sequence's model.
   * @param tools - the sequence's dice and its story.
   */
  constructor(
    private readonly model: ComponentModel,
    private readonly tools: ISequenceTools,
  ) {}

  /** @returns the steps to choose from, for one of the servers at its present time. */
  listSteps(service: IncidentService, nowMs: number): Array<() => Promise<void>> {
    return [
      () => this.open(service, nowMs),
      () => this.open(service, nowMs),
      () => this.draft(service, nowMs),
      () => this.update(service, nowMs),
      () => this.update(service, nowMs),
      () => this.update(service, nowMs),
      () => this.editTime(service, nowMs),
      () => this.editStart(service, nowMs),
      () => this.delete(service, nowMs),
    ];
  }

  /** Opens a public incident, or adds one that is over; often in the past. */
  private async open(service: IncidentService, nowMs: number): Promise<void> {
    const state = this.tools.pick([...openStates, IncidentState.resolved]);
    const displayAt = nowMs - this.tools.pick(agesMs);
    const startedAt = displayAt - this.tools.pick(agesMs);
    const components = this.chooseClaims();
    const { id, updateId } = this.makeIds('open', state, String(startedAt), String(displayAt));
    await service.open(describeRequest(`open ${id}`), {
      ...{ id, updateId, state, name: 'Outage', message: 'It is down.' },
      ...{ components, startedAt, displayAt },
    });
    const update = toModelUpdate(state, components, displayAt);
    const incident = { startedAt, updates: [update], deletedAt: null };
    this.model.incidents.set(id, incident);
    this.known.set(id, { model: incident, updateIds: [updateId], draft: null });
  }

  /** Lets the monitor draft an incident, which claims nothing yet. */
  private async draft(service: IncidentService, nowMs: number): Promise<void> {
    const startedAt = nowMs - this.tools.pick(agesMs);
    const components = this.chooseClaims();
    const { id, updateId } = this.makeIds('draft', String(startedAt));
    const { change, seenRevision } = describeRequest(`draft ${id}`);
    const actor = { kind: ChangeActorKind.monitor, id: null };
    await service.open(
      { change: { ...change, actor }, seenRevision },
      {
        ...{ id, updateId, state: IncidentState.draft, name: 'Outage', message: 'It is down.' },
        ...{ components, startedAt },
      },
    );
    const incident = { startedAt, updates: [], deletedAt: null };
    this.model.incidents.set(id, incident);
    this.known.set(id, { model: incident, updateIds: [], draft: toSaid(components) });
  }

  /** Adds an update now or between earlier ones, or publishes a draft. */
  private async update(service: IncidentService, nowMs: number): Promise<void> {
    const [id, incident] = this.pickKnown() ?? [];
    if (id === undefined || incident === undefined) return;
    const { updates, startedAt } = incident.model;
    const state = this.tools.pick([...openStates, IncidentState.resolved]);
    const lateMs = nowMs - this.tools.pick(agesMs);
    const isLate = updates[0] !== undefined && lateMs >= updates[0].atMs;
    const usualMs = Math.max(nowMs, updates.at(-1)?.atMs ?? startedAt);
    const isFirst = updates.length === 0;
    const components = state === IncidentState.resolved && !isFirst ? [] : this.chooseClaims();
    const words = ['update', id, state, isLate ? String(lateMs) : 'now'];
    const { updateId } = this.makeIds(...words);
    await service.update(describeRequest(`update ${updateId}`), id, {
      ...{ state, updateId, components, message: 'More is known.' },
      displayAt: isLate ? lateMs : undefined,
    });
    const update = toModelUpdate(state, components, isLate ? lateMs : usualMs);
    if (incident.draft !== null) update.said = new Map([...incident.draft, ...update.said]);
    incident.draft = null;
    const place = updates.findLastIndex(({ atMs }) => atMs <= update.atMs) + 1;
    updates.splice(place, 0, update);
    incident.updateIds.splice(place, 0, updateId);
  }

  /** Moves an update to another time between its neighbours, such as the end of an incident. */
  private async editTime(service: IncidentService, nowMs: number): Promise<void> {
    const [id, incident] = this.pickKnown() ?? [];
    if (id === undefined || incident === undefined) return;
    const { updates, startedAt } = incident.model;
    const place = updates.indexOf(this.tools.pick(updates));
    const update = updates[place];
    if (update === undefined) return;
    const fromMs = place === 0 ? startedAt : (updates[place - 1]?.atMs ?? 0) + 1;
    const toMs = Math.min(nowMs, (updates[place + 1]?.atMs ?? Infinity) - 1);
    if (toMs < fromMs) return;
    const displayAt = this.tools.pick([fromMs, toMs, Math.floor((fromMs + toMs) / 2)]);
    const updateId = incident.updateIds[place] ?? '';
    const changeId = this.tools.note('edit', id, updateId, String(displayAt));
    await service.editUpdate(describeRequest(changeId), id, updateId, { displayAt });
    update.atMs = displayAt;
  }

  /** Corrects when an incident began. */
  private async editStart(service: IncidentService, nowMs: number): Promise<void> {
    const [id, incident] = this.pickKnown() ?? [];
    if (id === undefined || incident === undefined) return;
    const latestMs = Math.min(nowMs, incident.model.updates[0]?.atMs ?? Infinity);
    const startedAt = latestMs - this.tools.pick(agesMs);
    const changeId = this.tools.note('start', id, String(startedAt));
    await service.change(describeRequest(changeId), id, { startedAt });
    incident.model.startedAt = startedAt;
  }

  private async delete(service: IncidentService, nowMs: number): Promise<void> {
    const [id] = this.pickKnown() ?? [];
    if (id === undefined || this.tools.pick([true, false])) return;
    await service.delete(describeRequest(this.tools.note('delete', id)), id);
    this.model.deleteIncident(id, nowMs);
    this.known.delete(id);
  }

  /** @returns one of the incidents; `undefined` when there is none. */
  private pickKnown(): [string, IKnownIncident] | undefined {
    return this.tools.pick([...this.known]);
  }

  /** @returns statuses for up to two components, archived ones left out. */
  private chooseClaims(): IClaimedStatus[] {
    const { ownStatuses, archivedIds } = this.model;
    const ids = [...ownStatuses.keys()].filter((id) => !archivedIds.has(id));
    const chosen = [this.tools.pick([...ids, undefined]), this.tools.pick([...ids, undefined])];
    return chosen
      .filter((id) => id !== undefined)
      .map((id) => ({ id, status: this.tools.pick(Object.values(ComponentStatus)) }));
  }

  /** Notes a step and makes ids from its number. */
  private makeIds(...words: string[]): { id: string; updateId: string } {
    const number = this.tools.note(...words).replace('step ', '');
    return { id: `i${number.padStart(11, '0')}`, updateId: `u${number.padStart(11, '0')}` };
  }
}

/** @returns what was said, the last word on a component winning. */
function toSaid(components: readonly IClaimedStatus[]): Map<string, ComponentStatus> {
  return new Map(components.map(({ id, status }) => [id, status]));
}

/** @returns an update of the model. */
function toModelUpdate(
  state: IncidentState,
  components: readonly IClaimedStatus[],
  atMs: number,
): IModelUpdate {
  return { atMs, isOpen: state !== IncidentState.resolved, said: toSaid(components) };
}
