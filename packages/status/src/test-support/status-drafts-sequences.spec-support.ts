import { expect, it } from 'vitest';

import type { ComponentStatus } from '../enums/component-status.enum.js';
import type { SignalState } from '../enums/signal-state.enum.js';
import type { IComponentSignal } from '../interfaces/i-component-signal.js';
import type { IStatusClockServices } from '../interfaces/i-status-clock-services.js';
import {
  buildClockwork,
  type IClockServers,
  openClockServers,
} from './status-clock-fixture.spec-support.js';
import { createComponents, describeRequest } from './status-components-fixture.spec-support.js';
import {
  DraftModel,
  type IModelIncident,
  type IModelSignal,
} from './status-drafts-model.spec-support.js';
import { readStoredIncidents } from './status-drafts-reading.spec-support.js';
import { keepModelSignal, moveSignal } from './status-drafts-signals.spec-support.js';
import { describeDowntime, goTo } from './status-downtimes-fixture.spec-support.js';
import { describeOpening, say } from './status-incidents-fixture.spec-support.js';
import {
  CountingRandom,
  interruptBeforeBatch,
  type IStatusStoreDatabases,
} from './status-store-fixture.spec-support.js';

const minuteMs = 60_000;

/** How many sequences there are, and how long each is. */
const [sequenceCount, stepCount] = [20, 70];

/** Something a person does: the write, and what it does to the model. */
interface IDeed {
  write: () => Promise<unknown>;
  expect: () => void;
}

/** One random sequence: checks, people, downtime, and two servers that are off now and then. */
class DraftSequence {
  readonly model: DraftModel;

  readonly seen = { drafts: 0, joins: 0, returns: 0, withdrawals: 0, dismissals: 0 };

  private readonly signals: IModelSignal[];

  private readonly random: CountingRandom;

  private requestCount = 0;

  /** When each downtime was planned. */
  private readonly plannedAt = new Map<string, number>();

  constructor(
    private readonly servers: IClockServers,
    private readonly partIds: readonly string[],
    seed: number,
  ) {
    this.random = new CountingRandom(seed);
    this.signals = partIds.map(() => ({
      ...{ state: 'passing', failingSince: null, passingSince: null, status: 'major_outage' },
    }));
    this.model = new DraftModel(this.signals);
  }

  /** Lets some time pass, then does one random thing. */
  async step(): Promise<void> {
    await this.passTime();
    const act = this.pick([
      (): Promise<void> => this.follow(),
      (): Promise<void> => this.follow(),
      (): Promise<void> => this.follow(),
      (): Promise<void> => this.followInterrupted(),
      (): Promise<void> => this.doDeed(),
      (): Promise<void> => this.doDeed(),
      (): Promise<void> => Promise.resolve(),
    ]);
    await act();
    await this.check();
  }

  private readonly pick = <T>(choices: readonly T[]): T => {
    const choice = choices[Math.floor(this.random.nextFloat() * choices.length)];
    if (choice === undefined) throw new Error('nothing to pick');
    return choice;
  };

  private get nowMs(): number {
    return this.servers.firstClock.nowMs;
  }

  private async passTime(): Promise<void> {
    const { firstClock, secondClock, first } = this.servers;
    firstClock.nowMs += this.pick([1, 1, 1, 2, 4, 9, 20]) * minuteMs;
    secondClock.nowMs = firstClock.nowMs;
    this.signals.forEach((signal, part) => {
      moveSignal(signal, this.nowMs, this.pick);
      if (signal.state === 'passing') this.model.dismissed.delete(part);
    });
    await first.outsideWrites.write(
      this.signals.map((signal, part) => keepModelSignal(this.partIds[part] ?? '', signal)),
    );
  }

  /** One server follows the checks, or both at once. */
  private async follow(): Promise<void> {
    const { firstClockwork, secondClockwork } = this.servers;
    const servers = this.pick([[firstClockwork], [firstClockwork, secondClockwork]]);
    await Promise.all(servers.map((server) => this.followOn(server)));
    this.expectFollowed();
  }

  private followOn({ drafts }: IStatusClockServices): Promise<void> {
    const signals = this.signals.map((signal, part): IComponentSignal => ({
      ...{ componentId: this.partIds[part] ?? '', verdicts: [] },
      ...{ state: signal.state as SignalState, failingSince: signal.failingSince },
      passingSince: signal.passingSince,
      status: signal.state === 'failing' ? (signal.status as ComponentStatus) : null,
    }));
    return drafts.followSignals('page', signals);
  }

  /** Follows the checks in the model, and counts what that did. */
  private expectFollowed(): void {
    const before = new Map(
      this.model.incidents.map((one) => [one, { state: one.state, size: one.statuses.size }]),
    );
    this.model.follow(this.nowMs);
    for (const incident of this.model.incidents) {
      const old = before.get(incident);
      this.seen.drafts += Number(old === undefined);
      this.seen.joins += Number(incident.statuses.size > (old?.size ?? 1));
      this.seen.returns += Number(old?.state === 'withdrawn' && incident.state === 'draft');
      this.seen.withdrawals += Number(old?.state === 'draft' && incident.state === 'withdrawn');
    }
  }

  /** A person does something between the decision of a server and its write. The next look then finds what is left to do. */
  private async followInterrupted(): Promise<void> {
    const deed = this.chooseDeed();
    let batchCount = 0;
    const { database, firstClock, gate } = this.servers;
    const interrupted = interruptBeforeBatch(database, async () => {
      batchCount += 1;
      if (batchCount === 1) await deed?.write();
    });
    await this.followOn(buildClockwork(interrupted, firstClock, gate));
    if (batchCount > 0) deed?.expect();
    this.expectFollowed();
    await this.followOn(this.servers.secondClockwork);
  }

  private async doDeed(): Promise<void> {
    const deed = this.chooseDeed();
    await deed?.write();
    deed?.expect();
  }

  private chooseDeed(): IDeed | null {
    if (this.random.nextFloat() < 0.25) return this.report();
    if (this.random.nextFloat() < 0.35) return this.changeDowntime();
    const known = this.model.incidents.filter(({ id }) => id !== null);
    return known.length === 0 ? null : this.changeIncident(this.pick(known.slice(-4)));
  }

  private changeIncident(incident: IModelIncident): IDeed | null {
    const { state } = incident;
    if (this.random.nextFloat() < 0.06) return this.delete(incident);
    if (state === 'draft') {
      return this.pick([
        (): IDeed => this.move(incident, 'investigating'),
        (): IDeed => this.move(incident, 'dismissed'),
        (): IDeed => this.move(incident, 'dismissed'),
        (): IDeed => this.rename(incident),
      ])();
    }
    if (state === 'dismissed') return this.move(incident, 'investigating');
    if (state === 'withdrawn') return this.move(incident, 'resolved');
    // An incident is opened again only where no other one says the same, so that it is known which one covers.
    const isAlone = [...incident.statuses.keys()].every(
      (part) => this.model.listCovering(part).length === 0,
    );
    if (state === 'resolved') return isAlone ? this.move(incident, 'investigating') : null;
    return this.move(incident, 'resolved');
  }

  private move(incident: IModelIncident, state: string): IDeed {
    const { incidents } = this.servers.secondContent;
    const from = incident.state;
    const { model, signals } = this;
    const parts = [...incident.statuses.keys()];
    return {
      write: () => incidents.update(this.request(), incident.id ?? '', goTo(state as 'resolved')),
      expect: (): void => {
        const isPast = from === 'withdrawn';
        if (state === 'investigating') parts.forEach((part) => model.dismissed.delete(part));
        const wavedAway = parts.filter((part) =>
          state === 'dismissed'
            ? signals[part]?.state !== 'passing'
            : state === 'resolved' && !isPast && signals[part]?.state === 'failing',
        );
        wavedAway.forEach((part) => model.dismissed.add(part));
        this.seen.dismissals += wavedAway.length;
        const resolvedAt = isPast ? incident.resolvedAt : this.nowMs;
        Object.assign(incident, {
          ...{ state, isMonitors: false, lastUpdateAt: this.nowMs },
          resolvedAt: state === 'resolved' ? resolvedAt : null,
        });
      },
    };
  }

  private rename(incident: IModelIncident): IDeed {
    const { incidents } = this.servers.secondContent;
    return {
      write: () => incidents.change(this.request(), incident.id ?? '', { name: 'Mine' }),
      expect: () => (incident.isMonitors = false),
    };
  }

  private delete(incident: IModelIncident): IDeed {
    const { incidents } = this.servers.secondContent;
    return {
      write: () => incidents.delete(this.request(), incident.id ?? ''),
      expect: (): void => {
        this.model.incidents.splice(this.model.incidents.indexOf(incident), 1);
        for (const [part, link] of this.model.links) {
          if (link === incident) this.model.links.delete(part);
        }
      },
    };
  }

  /** A person reports a problem with one component. */
  private report(): IDeed | null {
    const part = Math.floor(this.random.nextFloat() * this.partIds.length);
    if (this.model.listCovering(part).length > 0) return null;
    const id = `report${String((this.requestCount += 1)).padStart(6, '0')}`;
    const components = [say(this.partIds[part] ?? '', 'partial_outage')];
    const opening = describeOpening('investigating', { id, components });
    return {
      write: () => this.servers.firstContent.incidents.open(this.request(), opening),
      expect: () =>
        this.model.incidents.push({
          ...{ id, state: 'investigating', isMonitors: false, startedAt: this.nowMs },
          ...{ resolvedAt: null, lastUpdateAt: this.nowMs, hasReturned: false },
          statuses: new Map([[part, 'partial_outage']]),
        }),
    };
  }

  /** A person plans downtime, starts it at once, or ends it. */
  private changeDowntime(): IDeed {
    const { downtimes } = this.servers.firstContent;
    const downtime = this.model.downtimes.find(({ endedAt }) => endedAt === null);
    if (downtime !== undefined && this.random.nextFloat() < 0.6) {
      const isBegun = downtime.startedAt <= this.nowMs;
      return {
        write: async (): Promise<void> => {
          if (isBegun) {
            await downtimes.update(this.request(), downtime.id, {
              ...goTo('in_progress'),
              displayAt: Math.max(downtime.startedAt, this.plannedAt.get(downtime.id) ?? 0),
            });
          }
          await downtimes.update(
            this.request(),
            downtime.id,
            goTo(isBegun ? 'completed' : 'cancelled'),
          );
        },
        expect: () => (downtime.endedAt = this.nowMs),
      };
    }
    const part = Math.floor(this.random.nextFloat() * this.partIds.length);
    const startedAt = this.nowMs + this.pick([0, 0, 3]) * minuteMs;
    const plannedEnd = startedAt + this.pick([5, 15, 40]) * minuteMs;
    const id = `downtm${String((this.requestCount += 1)).padStart(6, '0')}`;
    const componentIds = [this.partIds[part] ?? ''];
    const window = { scheduledFor: startedAt, scheduledUntil: plannedEnd };
    return {
      write: () =>
        downtimes.open(this.request(), describeDowntime({ id, componentIds, ...window })),
      expect: (): void => {
        this.plannedAt.set(id, this.nowMs);
        this.model.downtimes.push({ id, part, startedAt, plannedEnd, endedAt: null });
      },
    };
  }

  /** Compares every incident with the model's. */
  private async check(): Promise<void> {
    const stored = await readStoredIncidents(this.servers.first, this.partIds);
    const knownIds = new Set(this.model.incidents.map(({ id }) => id));
    const newIds = stored.map(({ id }) => id).filter((id) => !knownIds.has(id));
    for (const incident of this.model.incidents) incident.id ??= newIds.shift() ?? null;
    const expected = this.model.incidents.map(
      ({ id, state, isMonitors, startedAt, resolvedAt, statuses }) => ({
        ...{ id, state, isMonitors, startedAt, resolvedAt, statuses: [...statuses].sort() },
      }),
    );
    expect(stored).toEqual(expected);
  }

  private request(): ReturnType<typeof describeRequest> {
    this.requestCount += 1;
    return describeRequest(`deed ${String(this.requestCount)}`);
  }
}

/**
 * The test of random sequences against the slow model (F50, design part 3 §19).
 *
 * @param databases - opens the adapter's databases.
 */
export function defineDraftSequenceTests(databases: IStatusStoreDatabases): void {
  it('has the drafts of a slow model, whatever checks, people and servers do', async () => {
    const seen = { drafts: 0, joins: 0, returns: 0, withdrawals: 0, dismissals: 0 };
    for (let seed = 1; seed <= sequenceCount; seed += 1) {
      const servers = await openClockServers(databases);
      const others = await createComponents(servers.firstContent, 'Web', 'Mail');
      const partIds = [servers.componentId, ...others];
      const sequence = new DraftSequence(servers, partIds, seed * 100_000_007);
      for (let step = 0; step < stepCount; step += 1) await sequence.step();
      for (const name of Object.keys(seen) as Array<keyof typeof seen>) {
        seen[name] += sequence.seen[name];
      }
    }

    // The sequences are worth something only when all of this happened in them.
    expect(Math.min(...Object.values(seen)), JSON.stringify(seen)).toBeGreaterThan(10);
  }, 120_000);
}
