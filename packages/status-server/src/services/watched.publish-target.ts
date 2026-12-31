import type {
  IListedFile,
  IPublishedFile,
  IPublishOptions,
  IPublishTarget,
} from '@stainlex/status';

/**
 * A public store that says each time it has answered (F50, design part 1 §5.1). So whoever waits for a publishing pass can tell a
 * long one, such as the first of a page with years of incidents, from one that hangs.
 */
export class WatchedPublishTarget implements IPublishTarget {
  /**
   * @param target - the store.
   * @param noteAnswer - called after each call that did not fail.
   */
  constructor(
    private readonly target: IPublishTarget,
    private readonly noteAnswer: () => void,
  ) {}

  /** @inheritdoc */
  read(key: string): Promise<IPublishedFile | null> {
    return this.watch(this.target.read(key));
  }

  /** @inheritdoc */
  readBytes(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    return this.watch(this.target.readBytes(key));
  }

  /** @inheritdoc */
  write(key: string, body: Uint8Array, options: IPublishOptions): Promise<string | null> {
    return this.watch(this.target.write(key, body, options));
  }

  /** @inheritdoc */
  list(prefix: string): Promise<IListedFile[]> {
    return this.watch(this.target.list(prefix));
  }

  /** @inheritdoc */
  delete(key: string): Promise<void> {
    return this.watch(this.target.delete(key));
  }

  /** Waits for an answer, and says that it came. */
  private async watch<T>(call: Promise<T>): Promise<T> {
    const answer = await call;
    this.noteAnswer();
    return answer;
  }
}
