import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createStatusModule, type IStatusStore } from '@stainlex/status';
import {
  interruptBeforeBatch,
  openEmptyServers,
  type ITwoServers,
  type SettableClock,
} from '@stainlex/status/test-support/status-store-fixture';
import type { IRandom } from '@stainlex/writer-kit';

import { NodeSqliteStatusDatabase } from '../../../status-runners/src/services/node-sqlite.status-database.js';
import type { ISecretSource } from '../ports/secret-source.port.js';

/** `adminUrl` of the test's admin. */
export const adminUrl = 'https://admin.example.com';

/** Real randomness, so that no test rests on a value that a stranger could know. */
export const secretSource: ISecretSource = {
  createSecret: () => randomBytes(32).toString('base64url'),
};

/** Other numbers at every call, so that two people never get one id. */
export const random: IRandom = { nextFloat: () => randomBytes(4).readUInt32LE() / 2 ** 32 };

/** A person of the team, as a test puts one there. */
export interface ITestMember {
  /** `member.id`, also the name. */
  id: string;
  /** `member.email`. */
  email?: string;
  /** `member.role`; `reader` when left out. */
  role?: string;
  /** Whether an owner has switched them off. */
  isDisabled?: boolean;
  /** The issuer and the subject of a way to sign in that they have. */
  identity?: readonly [string, string];
}

/** An empty status database with two connections, as two servers have it. */
export class SignInWorld {
  /** The first server's store. */
  readonly store: IStatusStore;

  /** The second server's. */
  readonly secondStore: IStatusStore;

  /** The first server's clock. */
  readonly clock: SettableClock;

  private constructor(
    servers: ITwoServers,
    private readonly database: NodeSqliteStatusDatabase,
    private readonly closeDatabase: () => Promise<void>,
  ) {
    this.store = servers.first;
    this.secondStore = servers.second;
    this.clock = servers.firstClock;
  }

  /** Opens one; close it after the test. */
  static async open(): Promise<SignInWorld> {
    const folder = await mkdtemp(join(tmpdir(), 'status-sign-in-'));
    const file = join(folder, 'status.sqlite');
    const first = await NodeSqliteStatusDatabase.open(file, 'create');
    const second = await NodeSqliteStatusDatabase.open(file, 'create');
    const servers = await openEmptyServers({ openTwice: () => Promise.resolve([first, second]) });
    return new SignInWorld(servers, first, async () => {
      first.close();
      second.close();
      await rm(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    });
  }

  /**
   * Lets something happen between what a service reads and what it writes, once.
   *
   * @param happen - what the other server does at that moment.
   * @returns the store of the service.
   */
  openInterruptedStore(happen: () => Promise<unknown>): IStatusStore {
    let isDone = false;
    const database = interruptBeforeBatch(this.database, async () => {
      if (isDone) return;
      isDone = true;
      await happen();
    });
    return createStatusModule({ clock: this.clock, random }).createStore(database);
  }

  /** Closes the database and deletes it. */
  close(): Promise<void> {
    return this.closeDatabase();
  }

  /** Puts a person into the team. */
  async addMember({ id, email, role, isDisabled, identity }: ITestMember): Promise<void> {
    await this.store.outsideWrites.write([
      {
        sql: 'INSERT INTO member (id, name, email, role, createdAt, disabledAt) VALUES (?1, ?1, ?2, ?3, 0, ?4)',
        values: [id, email ?? null, role ?? 'reader', isDisabled === true ? 1 : null],
      },
    ]);
    if (identity !== undefined) {
      await this.store.outsideWrites.write([
        {
          sql: 'INSERT INTO memberIdentity (issuer, subject, memberId) VALUES (?1, ?2, ?3)',
          values: [...identity, id],
        },
      ]);
    }
  }

  /** Switches a person off, as an owner does. */
  async disableMember(id: string): Promise<void> {
    await this.store.outsideWrites.write([
      { sql: 'UPDATE member SET disabledAt = 1 WHERE id = ?1', values: [id] },
    ]);
  }

  /** Reads every row of a table. */
  readTable(name: string): Promise<Array<Record<string, string | number | null>>> {
    return this.store.reader.readAll({ sql: `SELECT * FROM ${name}`, values: [] });
  }
}
