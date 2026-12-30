import { expect } from 'vitest';

import { EmergencyAction } from '../enums/emergency-action.enum.js';
import { IncidentState } from '../enums/incident-state.enum.js';
import { PublishResult } from '../enums/publish-result.enum.js';
import type { EmergencyFile } from '../interfaces/i-emergency-file.js';
import type { IListedFile } from '../interfaces/i-listed-file.js';
import type { IPublishOutcome } from '../interfaces/i-publish-outcome.js';
import type { ISiteModel } from '../interfaces/i-site-model.js';
import type { ISiteDocumentSource } from '../interfaces/i-site-document-source.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import { createEmergencyPublisher } from '../status-emergency.module.js';
import { emergencyValidators } from './emergency-page.spec-support.js';
import type { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import {
  type IOrderCount,
  type IOrderWorld,
  KnownTurns,
  type Move,
  OrderSearch,
} from './order-search.spec-support.js';
import {
  type Beginning,
  copyStore,
  describeStore,
  publishBeginning,
  publishedAtMs,
  ReaderView,
  runToEnd,
} from './publish-orders.spec-support.js';
import {
  type IBelief,
  type IPageTruth,
  pastIncidentId,
  readJson,
  readStoredManifest,
  smallDocumentSource,
  SteppedPublisher,
} from './publish-orders-world.spec-support.js';
import { CountingRandom, SettableClock } from './status-store-fixture.spec-support.js';
import { type IWriterStance, SteppedWriter } from './stepped-writer.spec-support.js';

const minuteMs = 60_000;

/** Draws the page without the pages of the incidents that were opened from a laptop. */
const frontPageSource: ISiteDocumentSource = {
  createDocuments: async (model) => {
    const pastKey = `incidents/${pastIncidentId}`;
    const documents = await smallDocumentSource.createDocuments(model);
    return documents.filter(({ key }) => !key.startsWith('incidents/') || key === pastKey);
  },
  createOldDocuments: (request) => smallDocumentSource.createOldDocuments(request),
};

/** A person with a laptop and the store's key, who opens an incident without the admin, step by step. */
class SteppedLaptop extends SteppedWriter {
  /** What it needs of its last listing of the store when it writes the page. */
  private neededOfListing = '';

  /**
   * @param store - the public store.
   * @param clock - the clock of the world.
   * @param seed - tells the ids of one person from those of another; `null` for one who only publishes what is there.
   * @param isAdminThere - whether an admin may delete the files it has taken in.
   */
  constructor(
    store: InMemoryPublishTarget,
    private readonly clock: SettableClock,
    private readonly seed: number | null,
    private readonly isAdminThere: boolean,
  ) {
    super(store);
  }

  protected async run(): Promise<IPublishOutcome> {
    const publisher = createEmergencyPublisher(
      {
        target: this.createTargetOfFixedFiles(),
        validators: emergencyValidators,
        settings: { generator: '9.9.9', commandArguments: [], publishArguments: [] },
      },
      this.isAdminThere ? smallDocumentSource : frontPageSource,
      { clock: this.clock, random: new CountingRandom(this.seed ?? 1) },
    );
    if (this.seed === null) return publisher.publish();
    const { publication } = await publisher.write({
      incidentId: null,
      change: {
        action: EmergencyAction.openIncident,
        fields: {
          ...{ name: `Seen by ${String(this.seed)}`, message: 'It is down.' },
          state: IncidentState.investigating,
        },
      },
    });
    if (publication === null) throw new Error('The change is on record, and not on the page.');
    return publication;
  }

  protected override noteListing(files: readonly IListedFile[]): void {
    this.neededOfListing = files
      .filter(({ key }) => !key.startsWith('passes/') && !key.startsWith('site/'))
      .filter(({ key }) => key !== 'live.json')
      .map(({ entityTag, key }) => `${key} ${entityTag}`)
      .join();
  }

  /**
   * A command line works out the page from the model `publish.json` names and the files in `emergency/`. Of the rest of the
   * store it needs the tags of the pages, the front page included: it leaves those as they are that did not change, and replaces
   * the others only as it has seen them. `live.json` it reads by itself.
   */
  protected override describeClaimed(seenManifest: string): string {
    return `${seenManifest} ${this.neededOfListing}`;
  }

  /**
   * Reads files that never change without waiting to be told: what such a read gives does not depend on when it is made, so an
   * order in which only that moment differs is no other order. It is so for the live model, which stays for a day. Without an
   * admin, who deletes both, it is so for the files in `emergency/` too, and for writing a model, which nobody sees before
   * `publish.json` names it.
   */
  private createTargetOfFixedFiles(): IPublishTarget {
    const target = this.createTarget();
    const isFixed = (key: string): boolean =>
      key.startsWith('site/') || (!this.isAdminThere && key.startsWith('emergency/'));
    return {
      readBytes: (key) => target.readBytes(key),
      list: (prefix) => target.list(prefix),
      write: (key, body, options) =>
        key.startsWith('site/') && !this.isAdminThere
          ? this.writeNow(key, body, options)
          : target.write(key, body, options),
      delete: (key) => target.delete(key),
      read: (key) => (isFixed(key) ? this.store.read(key) : target.read(key)),
    };
  }
}

/** The page of one search, and who else than a laptop writes to it. */
export interface IEmergencyScene {
  /** What is public when both begin. */
  published: IPageTruth;
  /**
   * What the admin wants to publish at the same moment; `null` when the second writer is another laptop. Only with an admin
   * the page has the incidents' own pages, which only an admin deletes. Two laptops write them as they do the front page.
   */
  admin: IPageTruth | null;
  /** Whether the first laptop has no change of its own, and only publishes what is there. */
  isOnlyPublishing?: boolean;
}

/** One moment of a laptop and another writer on one page. */
interface IEmergencyMoment {
  view: ReaderView;
  belief: IBelief | null;
  stances: readonly [IWriterStance, IWriterStance];
  /** The incidents whose files were written, by the ids of the files. */
  recorded: Map<string, string>;
}

/** A laptop, and another laptop or the admin, on a copy of the beginning. */
class EmergencyOrderWorld implements IOrderWorld {
  /** The code that runs; `null` in a world that only {@link fork} leads on. */
  private writers: readonly [SteppedWriter, SteppedWriter] | null = null;

  private constructor(
    private readonly scene: IEmergencyScene,
    private readonly turns: KnownTurns,
    private readonly clock: SettableClock,
    private readonly moment: IEmergencyMoment,
  ) {}

  /** Makes the world in which both begin. */
  static open(
    beginning: Beginning,
    scene: IEmergencyScene,
    turns: KnownTurns,
  ): EmergencyOrderWorld {
    // Both begin within one second, so both want the same serial number, and their files have the same time.
    const clock = new SettableClock();
    clock.nowMs = publishedAtMs + minuteMs;
    const store = copyStore(beginning.store, clock);
    const belief =
      scene.admin === null ? null : { truth: scene.admin, note: beginning.note, taken: new Map() };
    const seed = scene.isOnlyPublishing === true ? null : 11;
    const writers = [
      new SteppedLaptop(store, clock, seed, belief !== null),
      belief === null
        ? new SteppedLaptop(store, clock, 22, false)
        : new SteppedPublisher(store, belief, clock),
    ] as const;
    const world = new EmergencyOrderWorld(scene, turns, clock, {
      ...{ view: new ReaderView(store), belief, recorded: new Map() },
      stances: [writers[0].stance, writers[1].stance],
    });
    world.writers = writers;
    return world;
  }

  async begin(): Promise<void> {
    for (const writer of this.writers ?? []) await writer.begin();
    this.readStances();
    this.moment.view.look();
  }

  listMoves(): Move[] {
    const [first, second] = this.moment.stances;
    const moves: Array<Move | null> = [
      first.outcome === null ? 'first' : null,
      second.outcome === null ? 'second' : null,
    ];
    return moves.filter((move) => move !== null);
  }

  async move(move: Move): Promise<void> {
    if (this.writers === null) throw new Error('Nobody runs in this world.');
    const place = move === 'first' ? 0 : 1;
    await this.turns.run(this.writers[place], this.describeSurroundings(place));
    this.readStances();
    this.look();
  }

  freeze(): EmergencyOrderWorld {
    const { belief, recorded, stances, view } = this.moment;
    return new EmergencyOrderWorld(this.scene, this.turns, this.clock, {
      view: view.copyTo(copyStore(view.store, this.clock)),
      belief: belief === null ? null : { ...belief, taken: new Map(belief.taken) },
      ...{ recorded: new Map(recorded), stances },
    });
  }

  async fork(move: Move): Promise<EmergencyOrderWorld | null> {
    const place = move === 'first' ? 0 : 1;
    const next = this.freeze();
    const { stances, view } = next.moment;
    const belief = place === 0 ? null : next.moment.belief;
    const surroundings = next.describeSurroundings(place);
    const stance = await this.turns.take(stances[place], surroundings, {
      ...{ store: view.store, belief },
    });
    if (stance === null) return null;
    next.moment.stances = place === 0 ? [stance, stances[1]] : [stances[0], stance];
    if (belief !== null) takeIn(belief, stances[place].nextStep, view.store);
    next.look();
    return next;
  }

  /** Looks at the store after a move. */
  private look(): void {
    const { recorded, view } = this.moment;
    view.look();
    for (const key of view.store.files.keys()) {
      if (!key.startsWith('emergency/') || recorded.has(key)) continue;
      recorded.set(key, readJson<EmergencyFile>(view.store, key).incidentId ?? '');
    }
    this.expectNothingLost();
  }

  private readStances(): void {
    if (this.writers === null) return;
    const [first, second] = this.writers;
    this.moment.stances = [first.stance, second.stance];
  }

  describe(): string {
    const { belief, stances, view } = this.moment;
    const writers = stances.map(({ historyKey }) => historyKey);
    return JSON.stringify([
      describeStore(view.store, belief !== null),
      writers,
      this.describeBelief(),
    ]);
  }

  /** @returns all but the store that decides what a writer does next. A laptop has no database. */
  private describeSurroundings(place: 0 | 1): string {
    return place === 0 ? 'first' : `second ${this.describeBelief()}`;
  }

  expectGoodEnd(): void {
    const { stances, view } = this.moment;
    for (const { outcome } of stances) expect(outcome?.diagnostics).toEqual([]);
    view.expectWhole([this.scene.admin ?? this.scene.published]);
    this.expectEveryIncident(view);
    const passes = [...view.store.files.keys()].filter((key) => key.startsWith('passes/'));
    expect(passes).toEqual([]);
  }

  /**
   * Lets every writer that is not at its end die now: a laptop loses its connection, or the admin its machine. Two minutes
   * later the next command line without a change of its own must put the page right, and so must the admin's next pass.
   */
  async expectMendedAfterDeath(knownDeaths: Set<string>): Promise<void> {
    const { belief, view } = this.moment;
    for (const isAdminNext of belief === null ? [false] : [false, true]) {
      const death = JSON.stringify([
        ...[isAdminNext, describeStore(view.store, belief !== null), view.highestSerial],
        isAdminNext ? this.describeBelief() : null,
      ]);
      if (knownDeaths.has(death)) continue;
      knownDeaths.add(death);
      await this.expectMendedBy(isAdminNext);
    }
  }

  /** Expects that one writer puts the page right, and then has nothing left to do. */
  private async expectMendedBy(isAdminNext: boolean): Promise<void> {
    const clock = new SettableClock();
    clock.nowMs = this.clock.nowMs + 2 * minuteMs;
    const view = this.moment.view.copyTo(copyStore(this.moment.view.store, clock));
    const createNext = this.createNextWriter(isAdminNext, view.store, clock);
    await runToEnd(view, createNext());
    const { published } = this.scene;
    const admin = this.scene.admin ?? published;
    view.expectWhole(isAdminNext ? [admin] : [published, admin]);
    this.expectEveryIncident(view);
    clock.nowMs += minuteMs;
    // The admin has deleted the files it took in, so their ids leave the model, once.
    if (isAdminNext) await runToEnd(view, createNext());
    expect(await runToEnd(view, createNext())).toBe(PublishResult.unchanged);
  }

  /** @returns a way to make whoever publishes after a death, as often as wanted. */
  private createNextWriter(
    isAdminNext: boolean,
    store: InMemoryPublishTarget,
    clock: SettableClock,
  ): () => SteppedWriter {
    const { belief: left } = this.moment;
    if (!isAdminNext || left === null)
      return () => new SteppedLaptop(store, clock, null, left !== null);
    const belief = { ...left, taken: new Map(left.taken) };
    return () => new SteppedPublisher(store, belief, clock);
  }

  /** Expects that every incident on record is on the page. */
  private expectEveryIncident({ store }: ReaderView): void {
    const { events } = readJson<ISiteModel>(store, 'index.html');
    const shownIds = events.map(({ id }) => id);
    expect(shownIds).toEqual(expect.arrayContaining([...this.moment.recorded.values()]));
  }

  /** Expects that a file is gone only when its change is on the page that counts. */
  private expectNothingLost(): void {
    const { recorded, view } = this.moment;
    const { files } = view.store;
    const goneIds = [...recorded].filter(([key]) => !files.has(key)).map(([, id]) => id);
    if (goneIds.length === 0) return;
    const { site } = readStoredManifest(view.store);
    const { events } = readJson<ISiteModel>(view.store, `site/${site}.json`);
    expect(events.map(({ id }) => id)).toEqual(expect.arrayContaining(goneIds));
  }

  private describeBelief(): string {
    const { belief } = this.moment;
    if (belief === null) return '';
    const { note, taken } = belief;
    return JSON.stringify([note, [...taken.keys()].sort()]);
  }
}

/** Lets the admin know a file that it has just read, as its intake does before the next step. */
function takeIn({ taken }: IBelief, step: string, store: InMemoryPublishTarget): void {
  const key = step.slice('read '.length);
  if (!step.startsWith('read emergency/') || !store.files.has(key)) return;
  const file = readJson<EmergencyFile>(store, key);
  taken.set(file.id, file);
}

/**
 * Runs a laptop against another laptop, or against the admin, in every order of their steps, with each of them, or both,
 * stopped at every moment, and expects every time that each incident on record is on the page.
 *
 * @param scene - the page.
 * @returns how much there was to run.
 */
export async function tryEveryEmergencyOrder(scene: IEmergencyScene): Promise<IOrderCount> {
  const beginning = await publishBeginning(scene.published);
  const turns = new KnownTurns();
  return new OrderSearch(() => EmergencyOrderWorld.open(beginning, scene, turns)).run();
}
