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
  type Beginning,
  copyStore,
  describeStore,
  type IOrderCount,
  type IOrderWorld,
  type Move,
  OrderSearch,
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
import { SteppedWriter } from './stepped-writer.spec-support.js';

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
    const isPass = ({ key }: IListedFile): boolean => key.startsWith('passes/');
    const hasPasses = files.some(isPass);
    this.neededOfListing = files
      .filter((file) => !isPass(file) && !file.key.startsWith('site/'))
      .filter(({ key }) => key !== 'live.json')
      .filter(({ key }) => key !== 'index.html' || !hasPasses)
      .map(({ entityTag, key }) => `${key} ${entityTag}`)
      .join();
  }

  /**
   * A command line works out the page from the model `publish.json` names and the files in `emergency/`. Of the rest of the
   * store it needs the tags of the pages it may leave as they are; `live.json` it reads by itself. The front page it writes in any
   * case, since that has the number in it; its tag counts only when no pass is open that explains another one.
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

/** A laptop, and another laptop or the admin, on a copy of the beginning. */
class EmergencyOrderWorld implements IOrderWorld {
  private readonly clock = new SettableClock();

  private readonly view: ReaderView;

  private readonly belief: IBelief | null;

  private readonly writers: readonly [SteppedWriter, SteppedWriter];

  /** The incidents whose files were written, by the ids of the files. */
  private readonly recorded = new Map<string, string>();

  constructor(
    beginning: Beginning,
    private readonly scene: IEmergencyScene,
  ) {
    // Both begin within one second, so both want the same serial number, and their files have the same time.
    this.clock.nowMs = publishedAtMs + minuteMs;
    const store = copyStore(beginning.store, this.clock);
    this.view = new ReaderView(store);
    this.belief =
      scene.admin === null ? null : { truth: scene.admin, note: beginning.note, taken: new Map() };
    this.writers = [
      new SteppedLaptop(
        ...([store, this.clock] as const),
        ...([scene.isOnlyPublishing === true ? null : 11, this.belief !== null] as const),
      ),
      this.belief === null
        ? new SteppedLaptop(store, this.clock, 22, false)
        : new SteppedPublisher(store, this.belief, this.clock),
    ];
  }

  async begin(): Promise<void> {
    for (const writer of this.writers) await writer.begin();
    this.view.look();
  }

  listMoves(): Move[] {
    const [first, second] = this.writers;
    const moves: Array<Move | null> = [
      first.canStep ? 'first' : null,
      second.canStep ? 'second' : null,
    ];
    return moves.filter((move) => move !== null);
  }

  async move(move: Move): Promise<void> {
    const [first, second] = this.writers;
    await (move === 'first' ? first : second).step();
    this.view.look();
    for (const key of this.view.store.files.keys()) {
      if (!key.startsWith('emergency/') || this.recorded.has(key)) continue;
      this.recorded.set(key, readJson<EmergencyFile>(this.view.store, key).incidentId ?? '');
    }
    this.expectNothingLost();
  }

  describe(): string {
    const writers = this.writers.map(({ historyKey }) => historyKey);
    return JSON.stringify([
      describeStore(this.view.store, this.belief !== null),
      writers,
      this.describeBelief(),
    ]);
  }

  expectGoodEnd(): void {
    for (const { outcome } of this.writers) expect(outcome?.diagnostics).toEqual([]);
    this.view.expectWhole([this.scene.admin ?? this.scene.published]);
    this.expectEveryIncident(this.view);
    const passes = [...this.view.store.files.keys()].filter((key) => key.startsWith('passes/'));
    expect(passes).toEqual([]);
  }

  /**
   * Lets every writer that is not at its end die now: a laptop loses its connection, or the admin its machine. Two minutes
   * later the next command line without a change of its own must put the page right, and so must the admin's next pass.
   */
  async expectMendedAfterDeath(knownDeaths: Set<string>): Promise<void> {
    for (const isAdminNext of this.belief === null ? [false] : [false, true]) {
      const death = JSON.stringify([
        ...[
          isAdminNext,
          describeStore(this.view.store, this.belief !== null),
          this.view.highestSerial,
        ],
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
    const view = this.view.copyTo(copyStore(this.view.store, clock));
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
    if (!isAdminNext || this.belief === null)
      return () => new SteppedLaptop(store, clock, null, this.belief !== null);
    const belief = { ...this.belief, taken: new Map(this.belief.taken) };
    return () => new SteppedPublisher(store, belief, clock);
  }

  /** Expects that every incident on record is on the page. */
  private expectEveryIncident({ store }: ReaderView): void {
    const { events } = readJson<ISiteModel>(store, 'index.html');
    const shownIds = events.map(({ id }) => id);
    expect(shownIds).toEqual(expect.arrayContaining([...this.recorded.values()]));
  }

  /** Expects that a file is gone only when its change is on the page that counts. */
  private expectNothingLost(): void {
    const { files } = this.view.store;
    const goneIds = [...this.recorded].filter(([key]) => !files.has(key)).map(([, id]) => id);
    if (goneIds.length === 0) return;
    const { site } = readStoredManifest(this.view.store);
    const { events } = readJson<ISiteModel>(this.view.store, `site/${site}.json`);
    expect(events.map(({ id }) => id)).toEqual(expect.arrayContaining(goneIds));
  }

  private describeBelief(): string {
    if (this.belief === null) return '';
    const { note, taken } = this.belief;
    return JSON.stringify([note, [...taken.keys()].sort()]);
  }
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
  return new OrderSearch(() => new EmergencyOrderWorld(beginning, scene)).run();
}
