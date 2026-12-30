import { createHash } from 'node:crypto';

import type { IListedFile } from '../interfaces/i-listed-file.js';
import type { IPublishOptions } from '../interfaces/i-publish-options.js';
import type { IPublishOutcome } from '../interfaces/i-publish-outcome.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';

/**
 * Stands for a text, so that a search need not keep the hundreds of thousands it meets.
 *
 * @param text - the text.
 * @returns 96 bits of its hash: the same for equal texts only.
 */
export function toTextKey(text: string): string {
  return createHash('sha256').update(text).digest('base64url').slice(0, 16);
}

/**
 * Leaves out of a file what no writer decides anything by: by how many milliseconds one change was dated after another, which
 * others its writer had seen, and the hashes that follow from both. So the ways that differ in nothing else go on as one.
 */
function forgetDetails(text: string): string {
  return text
    .replaceAll(/\b(\d{10})\d{3}\b/g, '$1')
    .replaceAll(/(:\d{2})\.\d{3}Z/g, '$1Z')
    .replaceAll(/"seen":\[[^\]]*\]/g, '"seen":[]')
    .replaceAll(/\b[\da-f]{64}\b/g, 'hash');
}

/** What a publisher and the test wait for each other with. */
interface IStepGate {
  /** Lets the publisher take the step it waits for. */
  release: () => void;
  /** Tells the test that the publisher is at its next step, or at its end. */
  noteArrival: () => void;
  /** Tells the test that the pass failed. */
  noteFailure: (reason: unknown) => void;
}

/**
 * Somebody who publishes, and takes a step only when it is told to.
 *
 * @remarks
 * A step is one call to the public store, or to the writer's database. All a writer does between two steps is its own
 * business, so these are all the points at which the order of two can matter.
 */
export abstract class SteppedWriter {
  /** Stands for all it has seen that it still knows: with the same key it goes on in the same way. */
  historyKey = '';

  /** How the pass ended; `null` while it runs. */
  outcome: IPublishOutcome | null = null;

  /** The numbers its rounds took, and whatever else a round knows of those before it. */
  protected readonly remembered: string[] = [];

  private lastStep = '';

  /** How many files were refused and looked up, and still have to ask whether somebody has published. */
  private pendingChecks = 0;

  private seenManifest = '';

  /** Ends with the last step that was begun. */
  private lastTaken: Promise<unknown> = Promise.resolve();

  private readonly gate: IStepGate = {
    release: () => undefined,
    noteArrival: () => undefined,
    noteFailure: () => undefined,
  };

  /** @param store - the public store. */
  constructor(protected readonly store: InMemoryPublishTarget) {}

  /** Whether it can take a step. */
  get canStep(): boolean {
    return this.outcome === null;
  }

  /** Begins, and waits for its first step. */
  async begin(): Promise<void> {
    const arrival = this.waitForArrival();
    void this.run().then(
      (outcome) => {
        this.outcome = outcome;
        this.historyKey = toTextKey(JSON.stringify(outcome));
        this.gate.noteArrival();
      },
      (reason: unknown) => {
        this.gate.noteFailure(reason);
      },
    );
    await arrival;
  }

  /** Does its work, with {@link createTarget} for the public store. */
  protected abstract run(): Promise<IPublishOutcome>;

  /** Hears what a list of the whole store gave. */
  protected noteListing(files: readonly IListedFile[]): void {
    void files;
  }

  /** Takes one step, and waits until it is at the next one or at its end. */
  async step(): Promise<void> {
    const arrival = this.waitForArrival();
    this.gate.release();
    await arrival;
  }

  private waitForArrival(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.gate.noteArrival = resolve;
      this.gate.noteFailure = reject;
    });
  }

  /** Takes steps one after the other, also those a writer begins at once, such as the files of one stage. */
  protected take<T>(
    name: string,
    run: () => T | Promise<T>,
    describe: (answer: T) => string,
  ): Promise<T> {
    const taken = this.lastTaken.then(() => this.takeNext(name, run, describe));
    this.lastTaken = taken.catch(() => undefined);
    return taken;
  }

  /** Waits to be told to take a step, takes it, and remembers what came of it. */
  private async takeNext<T>(
    name: string,
    run: () => T | Promise<T>,
    describe: (answer: T) => string,
  ): Promise<T> {
    await new Promise<void>((resolve) => {
      this.gate.release = resolve;
      this.gate.noteArrival();
    });
    const answer = await run();
    const described = describe(answer);
    const isNewRound = name === 'read publish.json' && !this.isCheck();
    if (/^list (?!emergency\/|$)/.test(name)) this.pendingChecks += 1;
    if (isNewRound) this.historyKey = toTextKey(this.describeRemembered());
    this.lastStep = name;
    this.historyKey = toTextKey(`${this.historyKey} ${name} ${described}`);
    if (isNewRound) this.seenManifest = described;
    const isClaimed = name.startsWith('write passes/') && described !== String(null);
    const known = isClaimed ? this.describeClaimed(this.seenManifest) : null;
    if (known !== null) this.historyKey = toTextKey(`${this.describeRemembered()} ${known}`);
    return answer;
  }

  /** Tells whether `publish.json` is read only to see that nobody has published: after a claim, and for a file that was refused. */
  private isCheck(): boolean {
    if (this.lastStep.startsWith('write passes/')) return true;
    if (this.pendingChecks === 0) return false;
    this.pendingChecks -= 1;
    return true;
  }

  /** @returns what a round knows of those before it. */
  private describeRemembered(): string {
    return [...new Set(this.remembered)].sort().join();
  }

  /**
   * Describes all a round still needs once it has its number: by then it has decided to write the page.
   *
   * @param seenManifest - the tag of the `publish.json` it began with.
   * @returns the description; `null` to go by all the round has seen, as long as nobody has worked out what it needs.
   */
  protected describeClaimed(seenManifest: string): string | null {
    void seenManifest;
    return null;
  }

  protected createTarget(): IPublishTarget {
    return {
      read: (key) =>
        this.take(
          `read ${key}`,
          () => {
            // It never changes, so it is read once and known from then on.
            if (key.startsWith('emergency/')) this.remembered.push(key);
            return this.store.read(key);
          },
          (file) => file?.entityTag ?? '',
        ),
      // No step: nobody who publishes reads one, only lists it.
      readBytes: (key) => this.store.readBytes(key),
      list: (prefix) =>
        this.take(
          `list ${prefix}`,
          async () => {
            const files = await this.store.list(prefix);
            if (prefix === '') this.noteListing(files);
            return files;
          },
          (files) => files.map(({ entityTag, key }) => `${key} ${entityTag}`).join(),
        ),
      write: (key, body, options) =>
        this.take(`write ${key}`, () => this.writeNow(key, body, options), String),
      delete: (key) =>
        this.take(
          `delete ${key}`,
          () => this.store.delete(key),
          () => '',
        ),
    };
  }

  /** Writes a file without waiting to be told. */
  protected async writeNow(
    key: string,
    body: Uint8Array,
    options: IPublishOptions,
  ): Promise<string | null> {
    if ((await this.store.write(key, body, options)) === null) return null;
    if (/^(?:passes|emergency)[/]/.test(key)) this.remembered.push(key);
    return this.nameVersion(key, body);
  }

  /** Gives a written file the tag S3 and a folder give it, which stands for its bytes: so equal stores look equal. */
  private nameVersion(key: string, body: Uint8Array): string {
    const entityTag = `"${toTextKey(forgetDetails(new TextDecoder().decode(body)))}"`;
    const file = this.store.files.get(key);
    if (file !== undefined) file.entityTag = entityTag;
    return entityTag;
  }
}
