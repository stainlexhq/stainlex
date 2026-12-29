import type { IClock } from '@stainlex/writer-kit';

import type { IListedFile } from '../interfaces/i-listed-file.js';
import type { IPublishOptions } from '../interfaces/i-publish-options.js';
import type { IPublishedFile } from '../interfaces/i-published-file.js';
import type { IBackupStore } from '../ports/backup-store.port.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';

/** What a spec can make an {@link InMemoryPublishTarget} do wrong. */
export enum PublishTargetFault {
  /** Every call rejects and nothing happens: the store is down, or the writer died before the call. */
  refuseAll = 'refuseAll',
  /** Every write and delete rejects and nothing happens; reads and lists still work: the key may only read. */
  refuseChanges = 'refuseChanges',
  /** Every call rejects, but a write or delete has happened: the connection broke before the answer came. */
  breakOff = 'breakOff',
  /** A write takes no notice of `ifMatch`. */
  ignoreIfMatch = 'ignoreIfMatch',
  /** A write takes no notice of `ifNoneMatch`. */
  ignoreCreateOnly = 'ignoreCreateOnly',
}

/** One call an {@link InMemoryPublishTarget} was given; the key of a list is its prefix. */
export interface IPublishTargetCall {
  operation: 'read' | 'write' | 'list' | 'delete';
  key: string;
}

/** One file an {@link InMemoryPublishTarget} holds, with the headers it would be served with. */
export interface IInMemoryPublishedFile {
  bytes: Uint8Array;
  entityTag: string;
  modifiedAt: Date;
  contentType: string;
  cacheControl: string;
}

/** What the writers of one in-memory store share. */
export interface IInMemoryPublishStore {
  files: Map<string, IInMemoryPublishedFile>;
  /** How many writes were made; it makes each entity tag new. */
  writeCount: number;
}

/** The clock of a store that was given none: it stands still. */
const standingClock: IClock = { now: () => new Date('2026-12-28T10:00:00.000Z') };

/**
 * An in-memory store for specs: an `IPublishTarget` with real conditions, which fails when a spec asks it to.
 *
 * @remarks
 * Set {@link fault} to make it fail, {@link changesBeforeFault} to let some writes and deletes through first, and
 * {@link beforeCall} to make it slow or to put the calls of two writers in an order. {@link openWriter} gives a second
 * writer of the same files with faults of its own, so one can die while the other goes on.
 */
export class InMemoryPublishTarget implements IPublishTarget, IBackupStore {
  /** Every call, in the order they were made. */
  readonly calls: IPublishTargetCall[] = [];

  /** What goes wrong; `null` when nothing does. */
  fault: PublishTargetFault | null = null;

  /** How many writes and deletes still work before {@link fault} begins; until then the reads work too. */
  changesBeforeFault = 0;

  /** Awaited before each call takes effect: a wait makes the store slow, a gate decides who goes first. */
  beforeCall: ((call: IPublishTargetCall) => Promise<void>) | null = null;

  /**
   * @param clock - gives each file its `modifiedAt`; without one the time stands still.
   * @param store - the files; leave it out for a new, empty store.
   */
  constructor(
    private readonly clock: IClock = standingClock,
    private readonly store: IInMemoryPublishStore = { files: new Map(), writeCount: 0 },
  ) {}

  /** The files by key. A spec may change them, as somebody else with the store's key could. */
  get files(): Map<string, IInMemoryPublishedFile> {
    return this.store.files;
  }

  /** @returns another writer of the same files, with no fault set and no calls recorded. */
  openWriter(): InMemoryPublishTarget {
    return new InMemoryPublishTarget(this.clock, this.store);
  }

  /** @inheritdoc */
  read(key: string): Promise<IPublishedFile | null> {
    return this.answer({ operation: 'read', key }, () => {
      const file = this.files.get(key);
      return file === undefined
        ? null
        : { text: new TextDecoder().decode(file.bytes), entityTag: file.entityTag };
    });
  }

  /** @inheritdoc */
  readBytes(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    return this.answer({ operation: 'read', key }, () => {
      const file = this.files.get(key);
      return file === undefined ? null : Uint8Array.from(file.bytes);
    });
  }

  /** @inheritdoc */
  write(key: string, body: Uint8Array, options: IPublishOptions): Promise<string | null> {
    return this.answer({ operation: 'write', key }, (fault) => {
      if (!this.isWriteAllowed(key, options, fault)) {
        return null;
      }
      this.store.writeCount += 1;
      const entityTag = `"tag-${this.store.writeCount}"`;
      this.files.set(key, {
        bytes: Uint8Array.from(body),
        entityTag,
        modifiedAt: this.clock.now(),
        contentType: options.contentType,
        cacheControl: options.cacheControl,
      });
      return entityTag;
    });
  }

  /** @inheritdoc */
  async writePieces(
    key: string,
    pieces: AsyncIterable<Uint8Array>,
    contentType: string,
  ): Promise<void> {
    const received: Uint8Array[] = [];
    for await (const piece of pieces) received.push(piece);
    const body = new Uint8Array(
      await new Blob(received.map((piece) => Uint8Array.from(piece))).arrayBuffer(),
    );
    await this.write(key, body, { contentType, cacheControl: '' });
  }

  /** @inheritdoc */
  list(prefix: string): Promise<IListedFile[]> {
    return this.answer({ operation: 'list', key: prefix }, () =>
      [...this.files]
        .filter(([key]) => key.startsWith(prefix))
        .map(([key, { entityTag, modifiedAt, bytes }]) => ({
          ...{ key, entityTag, modifiedAt },
          sizeBytes: bytes.byteLength,
        }))
        .sort((left, right) => (left.key < right.key ? -1 : 1)),
    );
  }

  /** @inheritdoc */
  delete(key: string): Promise<void> {
    return this.answer({ operation: 'delete', key }, () => {
      this.files.delete(key);
    });
  }

  /** Whether the condition of a write holds, or the fault makes the store ignore it. */
  private isWriteAllowed(
    key: string,
    options: IPublishOptions,
    fault: PublishTargetFault | null,
  ): boolean {
    const currentTag = this.files.get(key)?.entityTag;
    const isCreateRefused = options.ifNoneMatch === '*' && currentTag !== undefined;
    const isReplaceRefused = options.ifMatch !== undefined && currentTag !== options.ifMatch;
    return (
      (!isCreateRefused || fault === PublishTargetFault.ignoreCreateOnly) &&
      (!isReplaceRefused || fault === PublishTargetFault.ignoreIfMatch)
    );
  }

  /** Records a call, waits for `beforeCall`, and lets it take effect in one step unless the fault prevents that. */
  private async answer<T>(
    call: IPublishTargetCall,
    takeEffect: (fault: PublishTargetFault | null) => T,
  ): Promise<T> {
    this.calls.push(call);
    await this.beforeCall?.(call);
    const isChange = call.operation === 'write' || call.operation === 'delete';
    const fault = this.countCall(isChange);
    const isRefused =
      fault === PublishTargetFault.refuseAll ||
      (fault === PublishTargetFault.refuseChanges && isChange);
    if (isRefused) {
      throw new Error(`The store refused to ${call.operation} "${call.key}".`);
    }
    const outcome = takeEffect(fault);
    if (fault === PublishTargetFault.breakOff) {
      throw new Error(`The connection broke during the ${call.operation} of "${call.key}".`);
    }
    return outcome;
  }

  /** Counts a write or delete off {@link changesBeforeFault}, and gives the fault this call meets. */
  private countCall(isChange: boolean): PublishTargetFault | null {
    if (this.changesBeforeFault === 0) {
      return this.fault;
    }
    this.changesBeforeFault -= isChange ? 1 : 0;
    return null;
  }
}
