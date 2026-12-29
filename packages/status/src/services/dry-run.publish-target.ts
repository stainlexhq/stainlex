import type { IClock } from '@stainlex/writer-kit';

import type { IListedFile } from '../interfaces/i-listed-file.js';
import type { IPublishedFile } from '../interfaces/i-published-file.js';
import type { IPublishOptions } from '../interfaces/i-publish-options.js';
import type { IStoreChanges } from '../interfaces/i-store-changes.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';

/** A file that was written in a dry run. */
interface IPretendedFile extends IListedFile {
  body: Uint8Array<ArrayBuffer>;
}

/**
 * A store in which a publishing pass runs to its end and changes nothing: it reads the real one, and keeps in memory what is
 * written and deleted (F50, design appendix §C, `publish --dry-run`).
 *
 * @remarks
 * The pass itself decides what it would write, so a dry run can never say something else than the pass would do.
 */
export class DryRunPublishTarget implements IPublishTarget {
  private readonly files = new Map<string, IPretendedFile>();

  private readonly deletedKeys = new Set<string>();

  /**
   * @param target - the real store, which is only read.
   * @param clock - the only source of now, for when a file was written.
   */
  constructor(
    private readonly target: IPublishTarget,
    private readonly clock: IClock,
  ) {}

  /** @returns what would be different in the real store now. A file that came and went again is not in it. */
  async listChanges(): Promise<IStoreChanges> {
    const storedKeys = new Set((await this.target.list('')).map(({ key }) => key));
    return {
      writtenKeys: [...this.files.keys()].sort(),
      deletedKeys: [...this.deletedKeys].filter((key) => storedKeys.has(key)).sort(),
    };
  }

  /** @inheritdoc */
  async read(key: string): Promise<IPublishedFile | null> {
    const file = this.files.get(key);
    if (file === undefined) return this.deletedKeys.has(key) ? null : this.target.read(key);
    return { text: new TextDecoder().decode(file.body), entityTag: file.entityTag };
  }

  /** @inheritdoc */
  async readBytes(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    const file = this.files.get(key);
    if (file !== undefined) return file.body;
    return this.deletedKeys.has(key) ? null : this.target.readBytes(key);
  }

  /** @inheritdoc */
  async write(
    key: string,
    body: Uint8Array,
    { ifMatch, ifNoneMatch }: IPublishOptions,
  ): Promise<string | null> {
    if (ifMatch !== undefined || ifNoneMatch !== undefined) {
      const storedTag = (await this.read(key))?.entityTag;
      if (storedTag !== ifMatch) return null;
    }
    // The real tag is not known. One of its own for each write is all a pass needs.
    const entityTag = `dry-run-${String(this.files.size)}-${key}`;
    this.deletedKeys.delete(key);
    this.files.set(key, {
      ...{ key, entityTag, modifiedAt: this.clock.now(), sizeBytes: body.byteLength },
      body: Uint8Array.from(body),
    });
    return entityTag;
  }

  /** @inheritdoc */
  async list(prefix: string): Promise<IListedFile[]> {
    const isUntouched = ({ key }: IListedFile): boolean =>
      !this.files.has(key) && !this.deletedKeys.has(key);
    const pretended = [...this.files.values()].filter(({ key }) => key.startsWith(prefix));
    return [...(await this.target.list(prefix)).filter(isUntouched), ...pretended];
  }

  /** @inheritdoc */
  delete(key: string): Promise<void> {
    this.files.delete(key);
    this.deletedKeys.add(key);
    return Promise.resolve();
  }
}
