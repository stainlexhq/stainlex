import { createHash } from 'node:crypto';

import type { IListedFile } from '../interfaces/i-listed-file.js';
import type { IPublishOptions } from '../interfaces/i-publish-options.js';
import type { IPublishedFile } from '../interfaces/i-published-file.js';
import type { IPublishOutcome } from '../interfaces/i-publish-outcome.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { InMemoryPublishTarget } from './in-memory-publish-target.spec-support.js';
import type { IBelief } from './publish-orders-world.spec-support.js';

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

/** What a step can change: the public store, and what the writer keeps in a database of its own. */
export interface IStepWorld {
  store: InMemoryPublishTarget;
  /** `null` for a writer without a database. */
  belief: IBelief | null;
}

/** Takes a step in some world, and tells what the answer is as the history of the writer takes it in. */
export type StepAction = (world: IStepWorld) => Promise<string>;

/** The next step of a writer that has not begun. */
const doNothing: StepAction = () => Promise.resolve('');

/** Where a writer stands: all that matters of it to whoever wants to know what it does next. */
export interface IWriterStance {
  /** Stands for all it has seen that it still knows. */
  historyKey: string;
  /** How its pass ended; `null` while it runs. */
  outcome: IPublishOutcome | null;
  /** The name of its next step. */
  nextStep: string;
  /** Its next step. */
  act: StepAction;
  /** What it wrote after its last step without waiting to be told. */
  unasked: readonly StepAction[];
}

/** A write that was refused, and what the writer had seen before it. */
interface IRefusedWrite {
  name: string;
  historyKey: string;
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

  /** What the last step gave. */
  lastAnswer = '';

  private nextStep = '';

  private nextAction = doNothing;

  private refused: IRefusedWrite | null = null;

  private unasked: StepAction[] = [];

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

  /** Where it stands now. It stays so, whatever the writer does afterwards. */
  get stance(): IWriterStance {
    const { historyKey, nextAction: act, nextStep, outcome, unasked } = this;
    return { historyKey, outcome, nextStep, act, unasked };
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
    this.unasked = [];
    this.gate.release();
    await arrival;
  }

  private waitForArrival(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.gate.noteArrival = resolve;
      this.gate.noteFailure = reject;
    });
  }

  /**
   * Takes steps one after the other, also those a writer begins at once, such as the files of one stage.
   *
   * @param name - the step.
   * @param run - takes it.
   * @param describe - says what the answer was.
   * @param act - does the same as both in any world. It must not hold the writer, since it is kept.
   */
  protected take<T>(
    name: string,
    run: () => T | Promise<T>,
    describe: (answer: T) => string,
    act: StepAction,
  ): Promise<T> {
    const taken = this.lastTaken.then(() => {
      this.nextStep = name;
      this.nextAction = act;
      return this.takeNext(name, run, describe);
    });
    this.lastTaken = taken.catch(() => undefined);
    return taken;
  }

  /** Takes a step that is one call to the public store. */
  private takeCall<T>(
    name: string,
    call: IStoreCall<T>,
    learn: (answer: T) => void = () => undefined,
  ): Promise<T> {
    const run = async (): Promise<T> => {
      const answer = await call.make(this.store);
      learn(answer);
      return answer;
    };
    return this.take(name, run, call.describe, toAction(call));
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
    if (isLookAtRefused(name)) this.pendingChecks += 1;
    if (isNewRound) this.beginRound(described);
    this.noteAnswer(name, described);
    const isClaimed = name.startsWith('write passes/') && described !== String(null);
    const known = isClaimed ? this.describeClaimed(this.seenManifest) : null;
    if (known !== null) this.historyKey = toTextKey(`${this.describeRemembered()} ${known}`);
    return answer;
  }

  /**
   * Takes an answer into the history. A write that was refused, tried again and done is as good as one that was done at once: the
   * writer keeps nothing of it but the tag. So the history goes on as if it had not been refused.
   */
  private noteAnswer(name: string, described: string): void {
    const { refused } = this;
    const isRefusal = /^write (?!passes[/])/.test(name) && described === String(null);
    const known = name === refused?.name && !isRefusal ? refused.historyKey : this.historyKey;
    if (isRefusal) this.refused ??= { name, historyKey: this.historyKey };
    else if (!name.startsWith('read ')) this.refused = null;
    this.historyKey = toTextKey(`${known} ${name} ${described}`);
    this.lastStep = name;
    this.lastAnswer = described;
  }

  /** Forgets what the round before had seen. @param seenManifest - the tag of the `publish.json` that this one begins with. */
  private beginRound(seenManifest: string): void {
    this.historyKey = toTextKey(this.describeRemembered());
    this.refused = null;
    this.seenManifest = seenManifest;
  }

  /**
   * Tells whether `publish.json` is read only to see whether somebody has published: after a claim, for a file that was refused, and when
   * the model it named is gone.
   */
  private isCheck(): boolean {
    if (this.lastStep.startsWith('write passes/')) return true;
    if (this.lastStep.startsWith('read site/') && this.lastAnswer === '') return true;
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
        this.takeCall(`read ${key}`, toReadCall(key), () => {
          // It never changes, so it is read once and known from then on.
          if (key.startsWith('emergency/')) this.remembered.push(key);
        }),
      // No step: nobody who publishes reads one, only lists it.
      readBytes: (key) => this.store.readBytes(key),
      list: (prefix) =>
        this.takeCall(`list ${prefix}`, toListCall(prefix), (files) => {
          if (prefix === '') this.noteListing(files);
        }),
      write: (key, body, options) =>
        this.takeCall(`write ${key}`, toWriteCall(key, body, options), (entityTag) => {
          this.noteWritten(key, entityTag);
        }),
      delete: (key) => this.takeCall(`delete ${key}`, toDeleteCall(key)),
    };
  }

  /** Writes a file without waiting to be told. */
  protected async writeNow(
    key: string,
    body: Uint8Array,
    options: IPublishOptions,
  ): Promise<string | null> {
    const call = toWriteCall(key, body, options);
    this.unasked.push(toAction(call));
    const entityTag = await call.make(this.store);
    this.noteWritten(key, entityTag);
    return entityTag;
  }

  private noteWritten(key: string, entityTag: string | null): void {
    if (entityTag !== null && /^(?:passes|emergency)[/]/.test(key)) this.remembered.push(key);
  }
}

/** Tells whether a step reads a file of the page, which a writer does only after its write was refused. */
function isLookAtRefused(step: string): boolean {
  return /^read (?!the page$|(?:publish|live)[.]json$|(?:emergency|site|passes)[/])/.test(step);
}

/** One call to a public store, apart from the writer that makes it. */
interface IStoreCall<T> {
  make: (store: InMemoryPublishTarget) => Promise<T>;
  /** Says all of the answer that decides what its writer does. */
  describe: (answer: T) => string;
}

function toAction<T>({ describe, make }: IStoreCall<T>): StepAction {
  return async ({ store }) => describe(await make(store));
}

function toReadCall(key: string): IStoreCall<IPublishedFile | null> {
  return { make: (store) => store.read(key), describe: (file) => file?.entityTag ?? '' };
}

function toListCall(prefix: string): IStoreCall<IListedFile[]> {
  return {
    make: (store) => store.list(prefix),
    describe: (files) => files.map(({ entityTag, key }) => `${key} ${entityTag}`).join(),
  };
}

function toDeleteCall(key: string): IStoreCall<void> {
  return { make: (store) => store.delete(key), describe: () => '' };
}

/** Writes a file with the tag S3 and a folder give it, which stands for its bytes: so equal stores look equal. */
function toWriteCall(
  key: string,
  body: Uint8Array,
  options: IPublishOptions,
): IStoreCall<string | null> {
  const make = async (store: InMemoryPublishTarget): Promise<string | null> => {
    if ((await store.write(key, body, options)) === null) return null;
    const entityTag = `"${toTextKey(forgetDetails(new TextDecoder().decode(body)))}"`;
    const file = store.files.get(key);
    if (file !== undefined) file.entityTag = entityTag;
    return entityTag;
  };
  return { make, describe: String };
}
