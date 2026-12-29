import { expect, it } from 'vitest';

import { IncidentState } from '../enums/incident-state.enum.js';
import {
  buildClockwork,
  type IClockServers,
  openClockServers,
  setSignal,
} from './status-clock-fixture.spec-support.js';
import { describeRequest } from './status-components-fixture.spec-support.js';
import { goTo, requireDowntimeRead } from './status-downtimes-fixture.spec-support.js';
import {
  CountingRandom,
  interruptBeforeBatch,
  type IStatusStoreDatabases,
} from './status-store-fixture.spec-support.js';

const { scheduled, inProgress, completed, cancelled } = IncidentState;
const minuteMs = 60_000;

/** How many sequences there are, and how long each is. */
const [sequenceCount, stepCount] = [20, 70];

/** A downtime as the test expects it to be. */
interface IExpectedDowntime {
  startMs: number;
  endMs: number;
  isStarting: boolean;
  isEnding: boolean;
  isStartedByClock: boolean;
  /** The planned end that waited for the checks. */
  heldEndMs: number | null;
  /** The state and the time of each update. */
  moves: Array<[IncidentState, number]>;
}

/** Something a person does: the write, and what it does to what is expected. */
interface IDeed {
  write: () => Promise<unknown>;
  expect: () => void;
}

/** One random sequence: people, two servers whose clocks can be wrong, a gate, checks, and servers that were off. */
class ClockSequence {
  readonly expected = new Map<string, IExpectedDowntime>();

  private isFailing = false;

  private requestCount = 0;

  private readonly random: CountingRandom;

  constructor(
    private readonly servers: IClockServers,
    seed: number,
  ) {
    this.random = new CountingRandom(seed);
  }

  /** Does one random thing. */
  async step(): Promise<void> {
    const deeds: Array<() => Promise<void>> = [
      (): Promise<void> => this.plan(),
      (): Promise<void> => this.plan(),
      (): Promise<void> => this.doDeed(),
      (): Promise<void> => this.tick(),
      (): Promise<void> => this.tick(),
      (): Promise<void> => this.tick(),
      (): Promise<void> => this.tickInterrupted(),
      (): Promise<void> => this.tickInterrupted(),
      (): Promise<void> => this.changeChecks(),
      (): Promise<void> => this.changeGate(),
      (): Promise<void> => this.passTime(),
      (): Promise<void> => this.passTime(),
    ];
    await this.pick(deeds)();
    await this.check();
  }

  private pick<T>(choices: readonly T[]): T {
    const choice = choices[Math.floor(this.random.nextFloat() * choices.length)];
    if (choice === undefined) throw new Error('nothing to pick');
    return choice;
  }

  private get nowMs(): number {
    return this.servers.firstClock.nowMs;
  }

  /** Lets a minute pass, or hours in which every server was off; or sets the clocks back. */
  private passTime(): Promise<void> {
    const { firstClock, secondClock } = this.servers;
    firstClock.nowMs += this.pick([1, 1, 5, 20, 70, 600, -30]) * minuteMs;
    secondClock.nowMs = firstClock.nowMs;
    return Promise.resolve();
  }

  private async plan(): Promise<void> {
    const startMs = this.nowMs + this.pick([0, 1, 5, 30, 90]) * minuteMs;
    const endMs = startMs + this.pick([1, 5, 30, 60]) * minuteMs;
    const [isStarting, isEnding] = [this.pick([true, true, false]), this.pick([true, true, false])];
    const { downtimes } = this.servers.firstContent;
    const { target } = await downtimes.open(this.makeRequest(), {
      ...{ name: 'Upgrade', message: 'Planned.', componentIds: [this.servers.componentId] },
      ...{ scheduledFor: startMs, scheduledUntil: endMs },
      ...{ isStartAutomatic: isStarting, isEndAutomatic: isEnding },
    });
    this.expected.set(target.id, {
      ...{ startMs, endMs, isStarting, isEnding, isStartedByClock: false, heldEndMs: null },
      moves: [[scheduled, this.nowMs]],
    });
  }

  /** A person does something with a downtime that is not over. */
  private async doDeed(): Promise<void> {
    const deed = this.chooseDeed();
    await deed?.write();
    deed?.expect();
  }

  private chooseDeed(): IDeed | null {
    const open = [...this.expected].filter(([, one]) => !isOver(one));
    if (open.length === 0) return null;
    const [id, downtime] = this.pick(open);
    const next = this.pick(
      stateOf(downtime) === scheduled
        ? [inProgress, inProgress, cancelled, 'extend' as const]
        : [completed, cancelled, 'extend' as const, 'extend' as const, stateOf(downtime)],
    );
    const { downtimes } = this.servers.secondContent;
    const request = this.makeRequest();
    if (next === 'extend') {
      const endMs = Math.max(downtime.endMs, this.nowMs) + this.pick([5, 30]) * minuteMs;
      return {
        write: () => downtimes.change(request, id, { scheduledUntil: endMs }),
        expect: () => (downtime.endMs = endMs),
      };
    }
    return {
      write: () => downtimes.update(request, id, goTo(next)),
      expect: () => addMove(downtime, next, this.nowMs),
    };
  }

  /** One server ticks, or both at once. */
  private async tick(): Promise<void> {
    const { firstClockwork, secondClockwork } = this.servers;
    const servers = this.pick([
      [firstClockwork],
      [secondClockwork],
      [firstClockwork, secondClockwork],
    ]);
    await Promise.all(servers.map(({ timeSteps }) => timeSteps.takeDueSteps('page')));
    this.expectTick();
  }

  /** A server ticks, and a person does something between its first decision and the write of it. */
  private async tickInterrupted(): Promise<void> {
    const { database, firstClock, gate } = this.servers;
    const deed = this.chooseDeed();
    let deedCount = 0;
    const interrupted = interruptBeforeBatch(database, async () => {
      deedCount += 1;
      if (deedCount === 1) await deed?.write();
    });
    await buildClockwork(interrupted, firstClock, gate).timeSteps.takeDueSteps('page');
    if (deedCount > 0) {
      deed?.expect();
      this.expectTick();
    } else {
      this.expectTick();
      await deed?.write();
      deed?.expect();
    }
  }

  private async changeChecks(): Promise<void> {
    this.isFailing = !this.isFailing;
    const { first, componentId } = this.servers;
    const state = this.isFailing ? 'failing' : this.pick(['passing', 'unknown', 'clearing']);
    await first.outsideWrites.write([setSignal(componentId, state)]);
  }

  private changeGate(): Promise<void> {
    this.servers.gate.isOpen = this.pick([true, true, false]);
    return Promise.resolve();
  }

  /** What a tick does to every downtime, said once more in the simplest way. */
  private expectTick(): void {
    for (const one of this.expected.values()) {
      this.expectStart(one);
      if (!one.isEnding || one.endMs > this.nowMs) continue;
      if (isRunning(one)) this.expectEnd(one);
      else if (stateOf(one) === scheduled) this.expectUnconfirmedEnd(one);
    }
  }

  /** Downtime that only a person starts, and nobody did. */
  private expectUnconfirmedEnd(one: IExpectedDowntime): void {
    if (!one.isStarting && this.servers.gate.isOpen) addMove(one, completed, one.endMs);
  }

  private expectStart(one: IExpectedDowntime): void {
    const isDue = one.isStarting && stateOf(one) === scheduled && one.startMs <= this.nowMs;
    if (!isDue || !this.servers.gate.isOpen) return;
    addMove(one, inProgress, one.startMs);
    one.isStartedByClock = true;
  }

  private expectEnd(one: IExpectedDowntime): void {
    const beganAt = one.moves.find(([state]) => state === inProgress)?.[1] ?? 0;
    if (!one.isStartedByClock && beganAt >= one.endMs) return;
    if (this.isFailing) {
      one.heldEndMs = one.endMs;
    } else if (this.servers.gate.isOpen) {
      addMove(one, completed, one.heldEndMs === one.endMs ? this.nowMs : one.endMs);
    }
  }

  /** Compares every downtime with what is expected. */
  private async check(): Promise<void> {
    for (const [id, { moves, endMs }] of this.expected) {
      const downtime = await requireDowntimeRead(this.servers.firstContent, id);
      expect(downtime.updates.map(({ state, displayAt }) => [state, displayAt])).toEqual(moves);
      expect(downtime.scheduledUntil).toBe(endMs);
    }
  }

  private makeRequest(): ReturnType<typeof describeRequest> {
    this.requestCount += 1;
    return describeRequest(`deed ${String(this.requestCount)}`);
  }
}

function stateOf({ moves }: IExpectedDowntime): IncidentState {
  return moves.at(-1)?.[0] ?? scheduled;
}

function isRunning(downtime: IExpectedDowntime): boolean {
  return stateOf(downtime) === inProgress;
}

function isOver(downtime: IExpectedDowntime): boolean {
  return [completed, cancelled].includes(stateOf(downtime));
}

/** Adds a move. Its time is never before that of the last one. */
function addMove({ moves }: IExpectedDowntime, state: IncidentState, atMs: number): void {
  moves.push([state, Math.max(atMs, moves.at(-1)?.[1] ?? 0)]);
}

/** The test of random sequences against a second telling of the rules. */
export function defineClockSequenceTests(databases: IStatusStoreDatabases): void {
  it('does what was planned and nothing else, whatever people, clocks and servers do', async () => {
    const seen = { starts: 0, heldEnds: 0, unconfirmedEnds: 0 };
    for (let seed = 1; seed <= sequenceCount; seed += 1) {
      const sequence = new ClockSequence(await openClockServers(databases), seed * 100_000_007);
      for (let step = 0; step < stepCount; step += 1) await sequence.step();
      for (const { isStartedByClock, heldEndMs, moves } of sequence.expected.values()) {
        seen.starts += Number(isStartedByClock);
        seen.heldEnds += Number(heldEndMs !== null);
        seen.unconfirmedEnds += Number(moves[1]?.[0] === completed);
      }
    }

    // The sequences are worth something only when all of this happened in them.
    expect(seen.starts).toBeGreaterThan(40);
    expect(seen.heldEnds).toBeGreaterThan(5);
    expect(seen.unconfirmedEnds).toBeGreaterThan(5);
  }, 120_000);
}
