import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IPublishTarget } from '../ports/publish-target.port.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';

/** Where a {@link ProcessSwitch} kills its process. */
export interface IStop {
  /** The number of the write, from 1; those of the database and of the public store are counted together. */
  atWrite: number;
  /** Whether that write still takes effect, only its answer being lost. */
  isWritten: boolean;
}

/**
 * Kills a process at one of its writes: that write is the last thing it does, and every later call rejects.
 *
 * @remarks
 * It counts what goes through it. So a test that stops at write 1, 2, 3 and so on, until the work gets to its end, has
 * stopped at every write there is.
 */
export class ProcessSwitch {
  /** The keys written to the public store, in the order the writes began. */
  readonly writtenKeys: string[] = [];

  /** Every call to the public store, such as `list emergency/`. */
  readonly calls: string[] = [];

  /** Whether the process has been killed. */
  isStopped = false;

  private writeCount = 0;

  /** @param stop - where to kill it; `null` to let it live. */
  constructor(private readonly stop: IStop | null = null) {}

  /** @returns the public store as the process reaches it. */
  wrapTarget(target: IPublishTarget): IPublishTarget {
    return {
      read: (key) => this.call(`read ${key}`, () => target.read(key)),
      readBytes: (key) => this.call(`read ${key}`, () => target.readBytes(key)),
      list: (prefix) => this.call(`list ${prefix}`, () => target.list(prefix)),
      write: (key, body, options) =>
        this.call(`write ${key}`, () => {
          this.writtenKeys.push(key);
          return this.change(() => target.write(key, body, options));
        }),
      delete: (key) => this.call(`delete ${key}`, () => this.change(() => target.delete(key))),
    };
  }

  /** @returns the database as the process reaches it. */
  wrapDatabase(database: IStatusDatabase): IStatusDatabase {
    return {
      readAll: async <TRow>(statement: IStatusStatement): Promise<TRow[]> => {
        this.assertAlive();
        return database.readAll<TRow>(statement);
      },
      writeBatch: async (statements): Promise<number[]> => {
        this.assertAlive();
        return this.change(() => database.writeBatch(statements));
      },
      backUp: () => database.backUp(),
    };
  }

  /** Records a call to the public store. */
  private async call<T>(name: string, run: () => Promise<T>): Promise<T> {
    this.assertAlive();
    this.calls.push(name);
    return run();
  }

  /** Counts a write, and kills the process at the chosen one. */
  private async change<T>(run: () => Promise<T>): Promise<T> {
    this.writeCount += 1;
    if (this.writeCount !== this.stop?.atWrite) return run();
    this.isStopped = true;
    if (this.stop.isWritten) await run();
    throw new Error('The process was killed.');
  }

  private assertAlive(): void {
    if (this.isStopped) throw new Error('The process was killed.');
  }
}
