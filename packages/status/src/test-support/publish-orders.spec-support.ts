import { expect } from 'vitest';

import { PublishResult } from '../enums/publish-result.enum.js';
import type { ILiveDocument } from '../interfaces/i-live-document.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import {
  type IOrderCount,
  type IOrderWorld,
  KnownTurns,
  type Move,
  OrderSearch,
} from './order-search.spec-support.js';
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
import type { IWriterStance, SteppedWriter } from './stepped-writer.spec-support.js';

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

/** One moment of two publishers on one page. */
interface IOrderMoment {
  clock: SettableClock;
  view: ReaderView;
  beliefs: readonly [IBelief, IBelief];
  stances: readonly [IWriterStance, IWriterStance];
  hasPersonWritten: boolean;
}

/** Two publishers, on a copy of the beginning. */
class OrderWorld implements IOrderWorld {
  /** The code that runs; `null` in a world that only {@link fork} leads on. */
  private publishers: readonly [SteppedPublisher, SteppedPublisher] | null = null;

  private constructor(
    private readonly scene: IOrderScene,
    private readonly turns: KnownTurns,
    private readonly moment: IOrderMoment,
  ) {}

  /** Makes the world in which both publishers begin. */
  static open(beginning: Beginning, scene: IOrderScene, turns: KnownTurns): OrderWorld {
    // Both begin within one second, so both want the same serial number.
    const clock = new SettableClock();
    clock.nowMs = publishedAtMs + minuteMs;
    const store = copyStore(beginning.store, clock);
    const first = { truth: scene.first, note: beginning.note, taken: new Map() };
    const noNote = {
      ...{ serial: 0, publishedRevision: 0, publishedChangeMark: null, passStartedAt: null },
    };
    const second =
      scene.second === null ? first : { truth: scene.second, note: noNote, taken: new Map() };
    const publishers = [
      new SteppedPublisher(store, first, clock),
      new SteppedPublisher(store, second, clock),
    ] as const;
    const world = new OrderWorld(scene, turns, {
      ...{ clock, view: new ReaderView(store), beliefs: [first, second] },
      ...{ stances: [publishers[0].stance, publishers[1].stance], hasPersonWritten: false },
    });
    world.publishers = publishers;
    return world;
  }

  async begin(): Promise<void> {
    for (const publisher of this.publishers ?? []) await publisher.begin();
    this.readStances();
    this.moment.view.look();
  }

  /** @returns all that can happen next. */
  listMoves(): Move[] {
    const [first, second] = this.moment.stances;
    const moves: Array<Move | null> = [
      first.outcome === null ? 'first' : null,
      second.outcome === null ? 'second' : null,
      this.scene.changed !== null && !this.moment.hasPersonWritten ? 'person' : null,
    ];
    return moves.filter((move) => move !== null);
  }

  async move(move: Move): Promise<void> {
    if (this.publishers === null) throw new Error('Nobody runs in this world.');
    if (move === 'person') this.writeAsPerson();
    else {
      const place = move === 'first' ? 0 : 1;
      await this.turns.run(this.publishers[place], this.describeSurroundings(place));
      this.readStances();
    }
    this.moment.view.look();
  }

  freeze(): OrderWorld {
    const { beliefs, hasPersonWritten, stances, view } = this.moment;
    const clock = new SettableClock();
    clock.nowMs = this.moment.clock.nowMs;
    const first = { ...beliefs[0] };
    const second = beliefs[0] === beliefs[1] ? first : { ...beliefs[1] };
    return new OrderWorld(this.scene, this.turns, {
      ...{ clock, view: view.copyTo(copyStore(view.store, clock)), beliefs: [first, second] },
      ...{ stances, hasPersonWritten },
    });
  }

  async fork(move: Move): Promise<OrderWorld | null> {
    const next = this.freeze();
    const { beliefs, stances, view } = next.moment;
    if (move === 'person') next.writeAsPerson();
    else {
      const place = move === 'first' ? 0 : 1;
      const stance = await this.turns.take(stances[place], next.describeSurroundings(place), {
        ...{ store: view.store, belief: beliefs[place] },
      });
      if (stance === null) return null;
      next.moment.stances = place === 0 ? [stance, stances[1]] : [stances[0], stance];
    }
    view.look();
    return next;
  }

  describe(): string {
    const { beliefs, hasPersonWritten, stances, view } = this.moment;
    const publishers = stances.map(({ historyKey }) => historyKey);
    // Two servers on one database are alike: it does not matter which of them is where.
    if (this.scene.second === null) publishers.sort();
    const believed = beliefs.map(describeBelief);
    return JSON.stringify([describeStore(view.store), publishers, believed, hasPersonWritten]);
  }

  /** @returns all but the store that decides what a publisher does next. Two servers on one database do the same. */
  private describeSurroundings(place: 0 | 1): string {
    const { beliefs, clock } = this.moment;
    const role = this.scene.second === null ? '' : String(place);
    return `${role} ${String(clock.nowMs)} ${describeBelief(beliefs[place])}`;
  }

  private readStances(): void {
    if (this.publishers === null) return;
    const [first, second] = this.publishers;
    this.moment.stances = [first.stance, second.stance];
  }

  /** Expects that both publishers left the page right, and had nothing to report. */
  expectGoodEnd(): void {
    const { beliefs, stances, view } = this.moment;
    for (const { outcome } of stances) expect(outcome?.diagnostics).toEqual([]);
    view.expectWhole([beliefs[0].truth, beliefs[1].truth, this.scene.first]);
    expect([...view.store.files.keys()].filter((key) => key.startsWith('passes/'))).toEqual([]);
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
    const { beliefs, clock: diedAt, view: left } = this.moment;
    for (const { note, truth } of new Set(beliefs)) {
      const death = JSON.stringify([
        ...[describeStore(left.store), describeBelief({ note, truth }), left.highestSerial],
      ]);
      if (knownDeaths.has(death)) continue;
      knownDeaths.add(death);
      const clock = new SettableClock();
      clock.nowMs = diedAt.nowMs + 2 * minuteMs;
      const view = left.copyTo(copyStore(left.store, clock));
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
    const { moment } = this;
    if (this.scene.changed !== null) moment.beliefs[0].truth = this.scene.changed;
    moment.clock.nowMs += 3 * minuteMs;
    moment.hasPersonWritten = true;
  }
}

/** @returns all of a belief that decides what a pass does. */
function describeBelief({ note, truth }: Pick<IBelief, 'note' | 'truth'>): string {
  return `${truth.mark} ${JSON.stringify(note)}`;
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
  const turns = new KnownTurns();
  return new OrderSearch(() => OrderWorld.open(beginning, scene, turns)).run();
}
