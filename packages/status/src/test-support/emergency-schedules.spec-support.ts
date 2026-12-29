import { expect } from 'vitest';

import type { ILiveDocument } from '../interfaces/i-live-document.js';
import { CatchUpGateService } from '../services/catch-up-gate.service.js';
import {
  minuteMs,
  type OpenDatabase,
  openRequest,
} from './emergency-intake-requests.spec-support.js';
import { IntakeWorld } from './emergency-intake-world.spec-support.js';
import type { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import { readLive, readManifest } from './publish-pass-fixture.spec-support.js';
import { requestAs } from './status-incidents-fixture.spec-support.js';

/** Who calls the public store. */
type Writer = 'admin' | 'laptop';

/** How many calls one writer makes before the other goes on. */
interface ITurn {
  writer: Writer;
  callCount: number;
}

/** In which order two writers go. The rest of both follows, the first one's first. */
export interface ISchedule {
  /** Who begins, and is interrupted. */
  first: Writer;
  /** After how many calls. */
  callsBefore: number;
  /** How many calls the other one makes meanwhile. */
  callsBetween: number;
  /** Whether the laptop has a change of its own, or only publishes what is there. */
  isChanging: boolean;
}

/** Lets two writers call the store in one given order. */
class TurnOrder {
  private readonly turns: ITurn[];

  private readonly ended = new Set<Writer>();

  private waiting: Array<() => void> = [];

  constructor({ callsBefore, callsBetween, first }: ISchedule) {
    const second = first === 'admin' ? 'laptop' : 'admin';
    this.turns = [
      { writer: first, callCount: callsBefore },
      { writer: second, callCount: callsBetween },
      { writer: first, callCount: Infinity },
      { writer: second, callCount: Infinity },
    ];
  }

  /** Waits until a writer may make its next call. */
  async take(writer: Writer): Promise<void> {
    while (this.findTurn()?.writer !== writer) {
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    }
    const turn = this.findTurn();
    if (turn !== undefined) turn.callCount -= 1;
    this.wakeAll();
  }

  /** Notes that a writer makes no more calls. */
  end(writer: Writer): void {
    this.ended.add(writer);
    this.wakeAll();
  }

  private findTurn(): ITurn | undefined {
    return this.turns.find(({ callCount, writer }) => callCount > 0 && !this.ended.has(writer));
  }

  private wakeAll(): void {
    this.waiting.splice(0).forEach((wake) => {
      wake();
    });
  }
}

/** Expects before each call that `live.json` has never gone back. */
class LiveWatch {
  private highest = 0;

  look({ files }: InMemoryPublishTarget): void {
    const text = new TextDecoder().decode(files.get('live.json')?.bytes);
    const { serial } = JSON.parse(text) as ILiveDocument;
    expect(serial).toBeGreaterThanOrEqual(this.highest);
    this.highest = serial;
  }
}

/**
 * Lets a laptop and the admin publish at once, in one order, with a real database, the real guard against an old copy and the
 * real gate. The exhaustive search has none of them, since it runs millions of passes.
 *
 * @param openDatabase - opens a new database.
 * @param schedule - the order.
 * @returns how many calls the first writer made; when it is no more than those before the interruption, there was none.
 */
export async function trySchedule(
  openDatabase: OpenDatabase,
  schedule: ISchedule,
): Promise<number> {
  const world = await IntakeWorld.open(await openDatabase());
  const gate = new CatchUpGateService(world.page.store.reader, world.page.clock);
  await world.page.services.components.change(requestAs('member', 'both'), 'webhooks0001', {
    description: 'Told by the admin',
  });
  const callCount = await runBoth(world, schedule);

  world.wait(2 * minuteMs);
  await world.publish();
  await expectWhole(world, schedule.isChanging ? 1 : 0);
  expect(await gate.isCaughtUp('page')).toBe(true);
  return callCount;
}

/** Runs both writers to their ends. @returns how many calls the first one made. */
async function runBoth(world: IntakeWorld, schedule: ISchedule): Promise<number> {
  const order = new TurnOrder(schedule);
  const watch = new LiveWatch();
  const counts = { admin: 0, laptop: 0 };
  const openWriter = (writer: Writer): InMemoryPublishTarget => {
    const target = world.target.openWriter();
    target.beforeCall = async (): Promise<void> => {
      await order.take(writer);
      counts[writer] += 1;
      watch.look(world.target);
    };
    return target;
  };
  const laptop = world.createLaptop(openWriter('laptop'));
  const admin = world.buildServer(undefined, openWriter('admin'));
  await Promise.all([
    (schedule.isChanging ? laptop.write(openRequest) : laptop.publish()).finally(() => {
      order.end('laptop');
    }),
    admin.publish().finally(() => {
      order.end('admin');
    }),
  ]);
  watch.look(world.target);
  return counts[schedule.first];
}

/** Expects that the page has everything once, and that `publish.json` speaks of this database. */
async function expectWhole(world: IntakeWorld, incidentCount: number): Promise<void> {
  const { components, events } = await world.readModel();
  expect(events).toHaveLength(incidentCount);
  expect(components[1]?.description).toBe('Told by the admin');
  expect((await world.readEntries()).map(({ state }) => state)).toEqual(
    events.map(() => 'takenIn'),
  );
  expect(await world.listFileIds()).toEqual([]);
  const { adminChangeMark, serial } = await readManifest(world.target);
  expect((await readLive(world.target)).serial).toBe(serial);
  const known = await world.page.store.reader.readAll({
    sql: 'SELECT id FROM change WHERE mark = ?1',
    values: [adminChangeMark],
  });
  expect(known).toHaveLength(1);
}
