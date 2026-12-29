import { expect, it } from 'vitest';

import { ComponentStatus } from '../enums/component-status.enum.js';
import type { IStatusContentServices } from '../interfaces/i-status-content-services.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusStore } from '../interfaces/i-status-store.js';
import {
  claim,
  describeRequest,
  type IComponentServers,
  type IShownSpan,
  moveTo,
  openComponentServers,
  openEvent,
  writeIncident,
} from './status-components-fixture.spec-support.js';
import { ComponentModel, joinSpans } from './status-components-model.spec-support.js';
import { RandomIncidents } from './status-incidents-sequences.spec-support.js';
import {
  CountingRandom,
  type IStatusStoreDatabases,
  startMs,
} from './status-store-fixture.spec-support.js';

/** The sequences that are run. To repeat a failed one alone, leave only its seed here. */
const seeds = [1, 22, 333, 4444, 55_555, 666_666, 197_975];

/** How many changes each sequence makes. */
const stepsPerSequence = 80;

/** The states a downtime can be in, and whether it then claims. Its service comes with task 1726. */
const downtimeStates = {
  ...{ scheduled: false, in_progress: true, verifying: true, completed: false, cancelled: false },
};

/** A span with the component it belongs to. */
interface IComponentSpan extends IShownSpan {
  componentId: string;
}

/** Makes random changes through two servers, and the same ones in a model. */
class RandomSequence {
  readonly model = new ComponentModel();

  /** What was done, for the message of a failure. */
  readonly story: string[] = [];

  private readonly random: CountingRandom;

  private readonly groupIds: string[] = [];

  private readonly incidents: RandomIncidents;

  private store: IStatusStore;

  private content: IStatusContentServices;

  /**
   * @param servers - the two servers.
   * @param seed - decides every step.
   */
  constructor(
    private readonly servers: IComponentServers,
    seed: number,
  ) {
    this.random = new CountingRandom(seed);
    this.store = servers.first;
    this.content = servers.firstContent;
    this.incidents = new RandomIncidents(this.model, {
      pick: <TItem>(items: readonly TItem[]): TItem => this.pick(items),
      note: (...words: string[]): string => this.note(...words),
    });
  }

  /** Lets some time pass, changes something through one of the servers, and brings the model up to date. */
  async step(): Promise<void> {
    const isFirst = this.random.nextFloat() < 0.5;
    this.store = isFirst ? this.servers.first : this.servers.second;
    this.content = isFirst ? this.servers.firstContent : this.servers.secondContent;
    // Sometimes nothing passes, and sometimes a clock is set back.
    const passedMs = this.pick([0, 1, 5000, 60_000, 86_400_000, -30_000]);
    const clock = isFirst ? this.servers.firstClock : this.servers.secondClock;
    clock.nowMs += passedMs;

    const change = this.pick([
      (): Promise<void> => this.createComponent(clock.nowMs),
      (): Promise<void> => this.setByHand(),
      (): Promise<void> => this.setByHand(),
      (): Promise<void> => this.archive(),
      (): Promise<void> => this.changeGroups(),
      (): Promise<void> => this.reorder(),
      (): Promise<void> => this.openEvent(),
      (): Promise<void> => this.openEvent(),
      (): Promise<void> => this.moveEvent(),
      (): Promise<void> => this.moveEvent(),
      (): Promise<void> => this.claimForEvent(),
      (): Promise<void> => this.claimForEvent(),
      (): Promise<void> => this.deleteEvent(),
      ...this.incidents.listSteps(this.content.incidents, clock.nowMs),
    ]);
    await change();
    this.model.settle(clock.nowMs);
  }

  /** @returns one of several, evenly. */
  private pick<TItem>(items: readonly TItem[]): TItem {
    return items[Math.floor(this.random.nextFloat() * items.length)] as TItem;
  }

  /** Notes a step and gives its change an id. */
  private note(...words: string[]): string {
    this.story.push(words.join(' '));
    return `step ${String(this.story.length)}`;
  }

  /** @returns a component on the page; `undefined` when there is none. */
  private pickCurrent(): string | undefined {
    const { ownStatuses, archivedIds } = this.model;
    return this.pick([...ownStatuses.keys()].filter((id) => !archivedIds.has(id)));
  }

  /** Makes a component with any status and perhaps a start date, and sends the request twice. */
  async createComponent(nowMs = startMs): Promise<void> {
    const ownStatus = this.pick(Object.values(ComponentStatus));
    const startDate = this.pick([null, '2026-11-01']);
    const request = describeRequest(this.note('create', ownStatus, String(startDate)));
    const groupId = this.pick([null, ...this.groupIds]);
    const fields = { name: 'Part', ownStatus, startDate, groupId };
    const { target } = await this.content.components.create(request, fields);
    // The same request again must not make a second component.
    await this.content.components.create(request, fields);
    // With a start date in the past it worked from that day until now.
    const workedSinceMs = startDate === null ? null : Date.UTC(2026, 10, 1);
    this.model.addComponent(target.id, ownStatus, workedSinceMs);
    this.model.settle(nowMs);
  }

  private async setByHand(): Promise<void> {
    const id = this.pickCurrent();
    if (id === undefined) return;
    const ownStatus = this.pick(Object.values(ComponentStatus));
    await this.content.components.change(describeRequest(this.note('set', id, ownStatus)), id, {
      ownStatus,
    });
    this.model.ownStatuses.set(id, ownStatus);
  }

  private async archive(): Promise<void> {
    const id = this.pickCurrent();
    if (id === undefined) return;
    await this.content.components.archive(describeRequest(this.note('archive', id)), id);
    this.model.archivedIds.add(id);
  }

  /** Makes a group, deletes one, or moves a component into one or out of it. */
  private async changeGroups(): Promise<void> {
    const id = this.pickCurrent();
    const groupId = this.pick([null, ...this.groupIds]);
    if (groupId === null || id === undefined) {
      const request = describeRequest(this.note('create group'));
      const componentIds = id === undefined ? [] : [id];
      const record = await this.content.componentGroups.create(request, {
        name: 'G',
        componentIds,
      });
      this.groupIds.push(record.target.id);
    } else if (this.random.nextFloat() < 0.3) {
      const request = describeRequest(this.note('delete group', groupId));
      await this.content.componentGroups.delete(request, groupId);
      this.groupIds.splice(this.groupIds.indexOf(groupId), 1);
    } else {
      const request = describeRequest(this.note('move', id, groupId));
      await this.content.components.change(request, id, { groupId: this.pick([null, groupId]) });
    }
  }

  private async reorder(): Promise<void> {
    const request = describeRequest(this.note('reorder'));
    await this.content.componentOrder.order(request, null, this.groupIds.toReversed());
  }

  private async openEvent(): Promise<void> {
    const [state, isOpen] = this.pick(Object.entries(downtimeStates));
    const id = `maintenance ${String(this.story.length)}`;
    this.model.events.set(id, { isOpen, claims: new Map() });
    const claims = [this.claimSomething(id), this.claimSomething(id)].flat();
    await this.write(this.note('open', id, state), [
      openEvent(id, 'maintenance', state),
      ...claims,
    ]);
  }

  private async moveEvent(): Promise<void> {
    const id = this.pick([...this.model.events.keys()]) as string | undefined;
    const event = this.model.events.get(id ?? '');
    if (id === undefined || event === undefined) return;
    const [state, isOpen] = this.pick(Object.entries(downtimeStates));
    event.isOpen = isOpen;
    await this.write(this.note('move', id, state), [moveTo(id, state)]);
  }

  private async claimForEvent(): Promise<void> {
    const id = this.pick([...this.model.events.keys()]) as string | undefined;
    if (id === undefined) return;
    await this.write(this.note('claim for', id), this.claimSomething(id));
  }

  private async deleteEvent(): Promise<void> {
    const id = this.pick([...this.model.events.keys()]) as string | undefined;
    if (id === undefined) return;
    this.model.events.delete(id);
    await this.write(this.note('delete', id), [
      { sql: 'DELETE FROM incident WHERE id = ?1', values: [id] },
    ]);
  }

  /** Claims a status for any component, an archived one too, in the model and as a statement. */
  private claimSomething(eventId: string): IStatusStatement[] {
    const componentId = this.pick([...this.model.ownStatuses.keys()]) as string | undefined;
    if (componentId === undefined) return [];
    const status = this.pick(Object.values(ComponentStatus));
    this.model.events.get(eventId)?.claims.set(componentId, status);
    return [claim(eventId, componentId, status)];
  }

  private async write(changeId: string, statements: readonly IStatusStatement[]): Promise<void> {
    await writeIncident(this.store, changeId, statements);
  }
}

/** Reads all spans, in the model's form. */
async function readAllSpans({ reader }: IStatusStore): Promise<Map<string, IShownSpan[]>> {
  const rows = await reader.readAll<IComponentSpan>({
    sql: `SELECT componentId, status, startedAt, endedAt FROM componentStatusSpan
  ORDER BY componentId, startedAt, endedAt IS NULL, endedAt, rowid`,
    values: [],
  });
  const spans = new Map<string, IShownSpan[]>();
  for (const { componentId, ...span } of rows) {
    spans.set(componentId, [...(spans.get(componentId) ?? []), span]);
  }
  return spans;
}

/** Checks that no two spans overlap, and that only the last one is open. */
function expectInOrder(spans: readonly IShownSpan[], message: string): void {
  const ends = spans.map(({ endedAt }) => endedAt);
  const nextStarts = spans.slice(1).map(({ startedAt }) => startedAt);
  const isInOrder = nextStarts.every((nextStart, at) => (ends[at] ?? Infinity) <= nextStart);
  expect(isInOrder, message).toBe(true);
  expect(ends.indexOf(null), message).toBe(ends.length - 1);
}

/**
 * The test of the invariant (F50, design part 1 §4.3): whatever happens, each component has one open span with the worst
 * claimed status, and spans that never overlap before it, with a gap only where the model has one. Incidents start, end and are corrected in the past too.
 *
 * @param databases - opens the adapter's databases.
 */
export function defineComponentSequenceTests(databases: IStatusStoreDatabases): void {
  it('has exactly one open span after any sequence', async () => {
    for (const seed of seeds) {
      const servers = await openComponentServers(databases);
      const sequence = new RandomSequence(servers, seed);
      await sequence.createComponent();
      await sequence.createComponent();
      for (let step = 1; step <= stepsPerSequence; step += 1) {
        await sequence.step();
        const spans = await readAllSpans(servers.first);
        const message = `seed ${String(seed)}, after: ${sequence.story.join('; ')}`;
        for (const shown of spans.values()) {
          expectInOrder(shown, message);
        }
        const joined = new Map([...spans].map(([id, shown]) => [id, joinSpans(shown)]));
        expect(joined, message).toEqual(sequence.model.listSpans());
      }
    }
  });

  it('shows the last word of two servers that change a component at the same time', async () => {
    const { first, firstContent, secondContent } = await openComponentServers(databases);
    const { target } = await firstContent.components.create(describeRequest('c'), { name: 'API' });

    for (let round = 0; round < 10; round += 1) {
      await Promise.all([
        firstContent.components.change(describeRequest(`a${String(round)}`), target.id, {
          ownStatus: ComponentStatus.degradedPerformance,
        }),
        secondContent.components.change(describeRequest(`b${String(round)}`), target.id, {
          ownStatus: ComponentStatus.majorOutage,
        }),
      ]);
      const [component] = await firstContent.components.list('page');
      expect(component?.shownStatus).toBe(component?.ownStatus);
    }

    const spans = (await readAllSpans(first)).get(target.id) ?? [];
    expect(spans.filter(({ endedAt }) => endedAt === null)).toHaveLength(1);
    expect(spans[0]?.startedAt).toBe(startMs);
  });
}
