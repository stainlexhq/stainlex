import { expect } from 'vitest';

import { PublishResult } from '../enums/publish-result.enum.js';
import type { ILiveDocument } from '../interfaces/i-live-document.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import {
  type IBelief,
  type IPageTruth,
  openIncidentId,
  pastIncidentId,
  readJson,
  readStoredManifest,
  SteppedPublisher,
} from './publish-orders-world.spec-support.js';
import { SettableClock, startMs } from './status-store-fixture.spec-support.js';
import { type SteppedWriter, toTextKey } from './stepped-writer.spec-support.js';

/** The pages of one search. */
export interface IOrderScene {
  /** What is public when both publishers begin. */
  published: IPageTruth;
  /** What the first publisher believes when it begins. */
  first: IPageTruth;
  /** What the second one believes, in a database of its own; `null` when both are servers on one database. */
  second: IPageTruth | null;
  /**
   * What a person makes of the first page at any moment, with one write; `null` when nobody writes. The write takes three
   * minutes, in which a step under way hangs: longer than a publisher has its lease.
   */
  changed: IPageTruth | null;
}

/** What a search found out. */
export interface IOrderCount {
  /** How many orders there are in which both publishers get to their end. */
  orders: number;
  /** How many different moments these orders have. */
  moments: number;
  /** How many different stores a later pass had to put right, after one publisher or both died. */
  deaths: number;
}

/** One thing that can happen next: a step of a writer, or the person's write. */
export type Move = 'first' | 'second' | 'person';

/** Two writers at one moment, whom a search takes from move to move. */
export interface IOrderWorld {
  /** Lets both begin. */
  begin(): Promise<void>;
  /** @returns all that can happen next. */
  listMoves(): Move[];
  /** Makes a move, and looks at what readers see. */
  move(move: Move): Promise<void>;
  /**
   * Describes the moment. From two moments with the same description everything goes on in the same way, whatever happened
   * before, so only one of them is followed.
   */
  describe(): string;
  /** Expects that both left the page right. */
  expectGoodEnd(): void;
  /** Lets every writer that is not at its end die now, and expects that the next one puts the page right. */
  expectMendedAfterDeath(knownDeaths: Set<string>): Promise<void>;
}

/** A way to a moment that has not been looked at. */
interface IOpenWay {
  moves: readonly Move[];
  /** The moment before the last move; `null` at the beginning. */
  from: string | null;
}

/** @returns a store of its own with the same files. */
export function copyStore(
  store: InMemoryPublishTarget,
  clock: SettableClock,
): InMemoryPublishTarget {
  const copy = new InMemoryPublishTarget(clock);
  for (const [key, file] of store.files) copy.files.set(key, { ...file });
  return copy;
}

/**
 * Describes all of a store that can matter to whoever comes next.
 *
 * @param store - the store.
 * @param isAdminThere - whether an admin may delete models. Without one they are left out: each is there before `publish.json`
 *   names it, and one that is not named was written in a round that was overtaken, or by a writer that died, and is never
 *   read.
 * @returns the keys with their tags.
 */
export function describeStore(store: InMemoryPublishTarget, isAdminThere = true): string[] {
  return [...store.files]
    .filter(([key]) => isAdminThere || !key.startsWith('site/'))
    .map(([key, { entityTag }]) => `${key} ${entityTag}`)
    .sort();
}

/** A store right after the first page was published, to copy for each way. */
export type Beginning = Pick<IBelief, 'note'> & { store: InMemoryPublishTarget };

/** When the page both writers begin from was published. */
export const publishedAtMs = startMs;
const minuteMs = 60_000;

/** Publishes the page both publishers begin from. */
export async function publishBeginning(truth: IPageTruth): Promise<Beginning> {
  const clock = new SettableClock();
  clock.nowMs = publishedAtMs;
  const store = new InMemoryPublishTarget(clock);
  const belief = {
    truth,
    note: { serial: 0, publishedRevision: 0, publishedChangeMark: null, passStartedAt: null },
    taken: new Map(),
  };
  const publisher = new SteppedPublisher(store, belief, clock);
  await publisher.begin();
  while (publisher.canStep) await publisher.step();
  return { store, note: belief.note };
}

/** A store as its readers see it, move after move. */
export class ReaderView {
  /** The front page seen under each serial number. */
  private readonly seenPages = new Map<number, string>();

  private liveSerial = 0;

  private seenTags = '';

  constructor(readonly store: InMemoryPublishTarget) {}

  /** @returns the highest serial number a reader has seen. */
  get highestSerial(): number {
    return Math.max(...this.seenPages.keys());
  }

  /** @returns the view of another store with the same files, by readers who have seen the same. */
  copyTo(store: InMemoryPublishTarget): ReaderView {
    const copy = new ReaderView(store);
    for (const [serial, text] of this.seenPages) copy.seenPages.set(serial, text);
    copy.liveSerial = this.liveSerial;
    return copy;
  }

  /** Looks at the store after a move, and expects what must hold at every moment. */
  look(): void {
    const { files } = this.store;
    const tags = ['index.html', 'live.json', 'publish.json'].map(
      (key) => files.get(key)?.entityTag,
    );
    if (tags.join() === this.seenTags) return;
    this.seenTags = tags.join();
    const model = readJson<ISiteModel>(this.store, 'index.html');
    const { serial: liveSerial } = readJson<ILiveDocument>(this.store, 'live.json');
    const text = JSON.stringify(model);
    // A tab that shows a number never fetches the page again for the same number.
    expect(this.seenPages.get(model.serial) ?? text).toBe(text);
    this.seenPages.set(model.serial, text);
    // No tab is sent to a page that is not committed, and none is told that an older page is the newest.
    expect(liveSerial).toBeLessThanOrEqual(readStoredManifest(this.store).serial);
    expect(liveSerial).toBeGreaterThanOrEqual(this.liveSerial);
    this.liveSerial = liveSerial;
  }

  /**
   * Expects that no file holds the past incident once it is deleted, the older models included. A model that was never
   * committed may, for a day: it can be that of a writer who is only slow.
   */
  expectNothingDeleted(): void {
    if (this.store.files.has(`incidents/${pastIncidentId}`)) return;
    const { dropped, files } = readStoredManifest(this.store);
    const isNamed = (key: string): boolean => key in files || key in dropped;
    for (const [key, { bytes }] of this.store.files) {
      if (key.startsWith('site/') && !isNamed(key)) continue;
      expect(new TextDecoder().decode(bytes)).not.toContain(pastIncidentId);
    }
  }

  /** Expects that every file is of one pass, that this shows one of some truths, and that no tab stays behind. */
  expectWhole(truths: readonly IPageTruth[]): void {
    const { files, serial, site } = readStoredManifest(this.store);
    for (const [key, { entityTag }] of Object.entries(files)) {
      expect(`${key} ${this.store.files.get(key)?.entityTag ?? 'is gone'}`).toBe(
        `${key} ${entityTag}`,
      );
    }
    const model = readJson<ISiteModel>(this.store, 'index.html');
    expect(readJson<ISiteModel>(this.store, `site/${site}.json`)).toEqual(model);
    const open = model.events.find(({ id }) => id === openIncidentId);
    expect(truths.map(({ mark }) => mark)).toContain(open?.name);
    const past = model.events.find(({ id }) => id === pastIncidentId);
    const pastKey = `incidents/${pastIncidentId}`;
    const pastPage = this.store.files.has(pastKey) ? readJson(this.store, pastKey) : undefined;
    expect(pastPage).toEqual(past);

    expect([model.serial, this.liveSerial]).toEqual([serial, serial]);
    expect(serial).toBe(this.highestSerial);
    const otherKeys = [...this.store.files.keys()].filter(
      (key) => !(key in files) && !/^(?:site|passes|emergency)\//.test(key),
    );
    expect(otherKeys.sort()).toEqual(['live.json', 'publish.json']);
  }
}

/** Runs one pass from its beginning to its end, with nobody in between, and expects that it has nothing to report. */
export async function runToEnd(view: ReaderView, publisher: SteppedWriter): Promise<PublishResult> {
  await publisher.begin();
  while (publisher.canStep) {
    await publisher.step();
    view.look();
  }
  expect(publisher.outcome?.diagnostics).toEqual([]);
  return publisher.outcome?.result ?? PublishResult.overtaken;
}

/** One run of two publishers, on a copy of the beginning. */
class OrderWorld implements IOrderWorld {
  private readonly clock = new SettableClock();

  private readonly view: ReaderView;

  private readonly beliefs: readonly [IBelief, IBelief];

  private readonly publishers: readonly [SteppedPublisher, SteppedPublisher];

  private hasPersonWritten = false;

  constructor(
    beginning: Beginning,
    private readonly scene: IOrderScene,
  ) {
    // Both begin within one second, so both want the same serial number.
    this.clock.nowMs = publishedAtMs + minuteMs;
    const store = copyStore(beginning.store, this.clock);
    this.view = new ReaderView(store);
    const first = { truth: scene.first, note: beginning.note, taken: new Map() };
    const noNote = {
      serial: 0,
      publishedRevision: 0,
      publishedChangeMark: null,
      passStartedAt: null,
    };
    const second =
      scene.second === null ? first : { truth: scene.second, note: noNote, taken: new Map() };
    this.beliefs = [first, second];
    this.publishers = [
      new SteppedPublisher(store, first, this.clock),
      new SteppedPublisher(store, second, this.clock),
    ];
  }

  async begin(): Promise<void> {
    for (const publisher of this.publishers) await publisher.begin();
    this.view.look();
  }

  /** @returns all that can happen next. */
  listMoves(): Move[] {
    const [first, second] = this.publishers;
    const moves: Array<Move | null> = [
      first.canStep ? 'first' : null,
      second.canStep ? 'second' : null,
      this.scene.changed !== null && !this.hasPersonWritten ? 'person' : null,
    ];
    return moves.filter((move) => move !== null);
  }

  async move(move: Move): Promise<void> {
    const [first, second] = this.publishers;
    if (move === 'first') await first.step();
    if (move === 'second') await second.step();
    if (move === 'person') this.writeAsPerson();
    this.view.look();
  }

  /**
   * Describes the moment. From two moments with the same description everything goes on in the same way, whatever happened
   * before, so only one of them is followed.
   */
  describe(): string {
    const publishers = this.publishers.map(({ historyKey }) => String(historyKey));
    // Two servers on one database are alike: it does not matter which of them is where.
    if (this.scene.second === null) publishers.sort();
    const beliefs = this.beliefs.map(describeBelief);
    return JSON.stringify([
      describeStore(this.view.store),
      publishers,
      beliefs,
      this.hasPersonWritten,
    ]);
  }

  /** Expects that both publishers left the page right, and had nothing to report. */
  expectGoodEnd(): void {
    for (const { outcome } of this.publishers) expect(outcome?.diagnostics).toEqual([]);
    this.view.expectWhole([this.beliefs[0].truth, this.beliefs[1].truth, this.scene.first]);
    expect([...this.view.store.files.keys()].filter((key) => key.startsWith('passes/'))).toEqual(
      [],
    );
  }

  /**
   * Lets every publisher that is not at its end die now, and expects that the next pass, two minutes later, puts the page
   * right, whoever runs it, and that the one after it finds nothing to do.
   *
   * @remarks
   * One that dies while the other goes on needs no moment of its own: that is the moment at which the other is at its end,
   * and it has taken no step since.
   *
   * @param knownDeaths - the stores that were put right before. This one is added.
   */
  async expectMendedAfterDeath(knownDeaths: Set<string>): Promise<void> {
    for (const { note, truth } of new Set(this.beliefs)) {
      const death = JSON.stringify([
        ...[
          describeStore(this.view.store),
          describeBelief({ note, truth }),
          this.view.highestSerial,
        ],
      ]);
      if (knownDeaths.has(death)) continue;
      knownDeaths.add(death);
      const clock = new SettableClock();
      clock.nowMs = this.clock.nowMs + 2 * minuteMs;
      const view = this.view.copyTo(copyStore(this.view.store, clock));
      const belief = { note, truth, taken: new Map() };
      await runToEnd(view, new SteppedPublisher(view.store, belief, clock));
      view.expectWhole([truth]);
      view.expectNothingDeleted();
      clock.nowMs += minuteMs;
      const next = new SteppedPublisher(view.store, belief, clock);
      expect(await runToEnd(view, next)).toBe(PublishResult.unchanged);
    }
  }

  private writeAsPerson(): void {
    if (this.scene.changed !== null) this.beliefs[0].truth = this.scene.changed;
    this.clock.nowMs += 3 * minuteMs;
    this.hasPersonWritten = true;
  }
}

/** @returns all of a belief that decides what a pass does. */
function describeBelief({ note, truth }: Pick<IBelief, 'note' | 'truth'>): string {
  return `${truth.mark} ${JSON.stringify(note)}`;
}

/** Follows every order of one scene. */
export class OrderSearch {
  /** What the moves from a moment lead to. A moment is kept as a key, since there are a hundred thousand of them. */
  private readonly nextMoments = new Map<string, string[]>();

  private readonly knownDeaths = new Set<string>();

  private readonly knownCounts = new Map<string, number>();

  private readonly openWays: IOpenWay[] = [{ moves: [], from: null }];

  private firstMoment = '';

  /** @param createWorld - makes the two writers anew, on a copy of the beginning. */
  constructor(private readonly createWorld: () => IOrderWorld) {}

  /** Runs until no way is left. */
  async run(): Promise<IOrderCount> {
    for (let way = this.openWays.pop(); way !== undefined; way = this.openWays.pop()) {
      const world = this.createWorld();
      const moves = [...way.moves];
      try {
        await world.begin();
        for (const move of moves) await world.move(move);
        await this.follow(world, moves, way.from);
      } catch (error) {
        throw new Error(`After: ${moves.join(', ')}`, { cause: error });
      }
    }
    return {
      orders: this.countOrders(this.firstMoment),
      moments: this.nextMoments.size,
      deaths: this.knownDeaths.size,
    };
  }

  /** Goes on until an end, or a moment that was looked at before, and leaves the other ways for later. */
  private async follow(world: IOrderWorld, moves: Move[], from: string | null): Promise<void> {
    let moment = this.arrive(world, from);
    while (!this.nextMoments.has(moment)) {
      this.nextMoments.set(moment, []);
      await world.expectMendedAfterDeath(this.knownDeaths);
      const [next, ...others] = world.listMoves();
      if (next === undefined) {
        world.expectGoodEnd();
        return;
      }
      for (const move of others) this.openWays.push({ moves: [...moves, move], from: moment });
      moves.push(next);
      await world.move(next);
      moment = this.arrive(world, moment);
    }
  }

  /** Notes where the last move led. */
  private arrive(world: IOrderWorld, from: string | null): string {
    const moment = toTextKey(world.describe());
    if (from === null) this.firstMoment = moment;
    else this.nextMoments.get(from)?.push(moment);
    return moment;
  }

  /** Counts the ways from a moment to an end. */
  private countOrders(moment: string): number {
    const known = this.knownCounts.get(moment);
    if (known !== undefined) return known;
    const nexts = this.nextMoments.get(moment) ?? [];
    const count = nexts.reduce((sum, next) => sum + this.countOrders(next), 0);
    this.knownCounts.set(moment, Math.max(count, 1));
    return Math.max(count, 1);
  }
}

/**
 * Runs two publishers against each other in every order of their steps, with a change at every moment and each of them, or
 * both, killed at every moment, and expects a good end each time.
 *
 * @remarks
 * No order is chosen by hand and none is left out. Where two orders lead to the same moment, what follows is run once.
 *
 * @param scene - the pages.
 * @returns how much there was to run.
 */
export async function tryEveryOrder(scene: IOrderScene): Promise<IOrderCount> {
  const beginning = await publishBeginning(scene.published);
  return new OrderSearch(() => new OrderWorld(beginning, scene)).run();
}
