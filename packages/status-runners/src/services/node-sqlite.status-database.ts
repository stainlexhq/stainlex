import { access, chmod, mkdtemp, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type * as NodeSqlite from 'node:sqlite';

import {
  assertSchemaNotNewer,
  DatabaseUnusableException,
  type IStatusStatement,
  readSchemaVersion,
} from '@stainlex/status';

import { NodeTooOldException } from '../exceptions/node-too-old.exception.js';
import type { IClosableStatusDatabase } from '../interfaces/i-closable-status-database.js';
import { copyFolderMark, deleteLeftCopies } from './left-copy.function.js';
import { readPieces } from './read-pieces.function.js';
import { describeUnusableDatabase, readUseOfFile } from './describe-unusable-database.function.js';

/** The first Node whose `node:sqlite` is a release candidate. */
const minimumNodeVersion = '24.15.0';

/** How long a statement waits for another process's write, such as a host command's, before the file counts as locked. */
const busyTimeoutMs = 5_000;

/** The `user_version` of a file that holds nothing of what 0.5.0 deleted; SQLite itself makes no use of the number, and 0 is a new file's. */
const clearedFileVersion = 1;

/**
 * The status database in one SQLite file, through Node's own `node:sqlite` (F50, design part 1 §4.1).
 *
 * @remarks
 * `node:sqlite` is a release candidate since Node 24.15.0 and not yet stable, so only this file touches it, and it is
 * loaded when a database is opened and not before: the rest of the CLI runs on an older Node 24. Used here, all in
 * https://nodejs.org/docs/v24.15.0/api/sqlite.html (retrieved 2026-12-29): `DatabaseSync` with `timeout`, `readOnly` and
 * `enableForeignKeyConstraints`, `exec`, `prepare`, `isTransaction`, `close`, `StatementSync` `all`, `run` and `sourceSQL`, and
 * `backup`, the online backup (added in 23.8.0).
 *
 * The file is in WAL mode with `synchronous = FULL`, so a committed batch survives a killed process and a power cut
 * (https://www.sqlite.org/wal.html). WAL does not work over a network file system. Several processes may have the file
 * open, a host command beside the server; each batch holds the write lock for its own length only.
 *
 * What is deleted is overwritten with zeros at once (`secure_delete`), since a backup copies the free pages too: an address
 * that somebody had deleted must not be in it.
 */
export class NodeSqliteStatusDatabase implements IClosableStatusDatabase {
  private constructor(
    private readonly sqlite: typeof NodeSqlite,
    private readonly connection: NodeSqlite.DatabaseSync,
    private readonly filePath: string,
    /** @inheritdoc */
    readonly fileId: string | undefined,
  ) {}

  /**
   * Opens the file, and refuses one that is damaged, that a newer stainlex wrote, or that it cannot write.
   *
   * @param filePath - the database file; its folder must exist, on a local disk.
   * @param missingFile - whether a file that does not exist is refused or created.
   * @param nodeVersion - the running Node's version; only a test gives another.
   * @returns the open database, its schema as it was found.
   * @throws {NodeTooOldException} on a Node before 24.15.
   * @throws {DatabaseUnusableException} when the file cannot be used.
   */
  static async open(
    filePath: string,
    missingFile: 'refuse' | 'create' = 'refuse',
    nodeVersion: string = process.versions.node,
  ): Promise<NodeSqliteStatusDatabase> {
    if (isOlderThanMinimum(nodeVersion)) {
      throw new NodeTooOldException(nodeVersion, minimumNodeVersion);
    }
    const sqlite = await import('node:sqlite');
    await (missingFile === 'create' ? createPrivateFile(filePath) : assertFileExists(filePath));
    const connection = connect(sqlite, filePath);
    try {
      const database = new NodeSqliteStatusDatabase(
        ...([sqlite, connection, filePath, await readFileId(filePath)] as const),
      );
      await assertSchemaNotNewer(database, filePath);
      prepareConnection(connection, filePath);
      return database;
    } catch (error) {
      connection.close();
      throw toFailure(filePath, error);
    }
  }

  /**
   * Finds out whether a file is open anywhere, and if not, puts everything of it into the one file: only the last connection
   * can take SQLite out of WAL mode (https://www.sqlite.org/pragma.html#pragma_journal_mode, retrieved 2026-12-29).
   *
   * @param filePath - the database file, which must be there.
   * @returns `free` when nobody has it open; `inUse` when somebody does, and nothing was changed; `damaged` when it is no
   *   database that can be read, so nobody can tell.
   * @throws {DatabaseUnusableException} when the file cannot be written.
   */
  static async closeForAll(filePath: string): Promise<'free' | 'inUse' | 'damaged'> {
    const connection = connect(await import('node:sqlite'), filePath);
    try {
      const { journal_mode: mode } = connection.prepare('PRAGMA journal_mode = DELETE').get() ?? {};
      return mode === 'delete' ? 'free' : 'inUse';
    } catch (error) {
      const outcome = readUseOfFile(error);
      if (outcome === null) throw toFailure(filePath, error);
      return outcome;
    } finally {
      connection.close();
    }
  }

  /** @inheritdoc */
  readAll<TRow>(statement: IStatusStatement): Promise<TRow[]> {
    return this.attempt(() => this.prepareOne(statement.sql).all(...statement.values) as TRow[]);
  }

  /**
   * @inheritdoc
   *
   * @remarks
   * Nothing is awaited between `BEGIN` and `COMMIT`, so no other call can slip into the transaction. A count means
   * something for an `INSERT`, `UPDATE` or `DELETE` only: SQLite repeats the last one's after a `CREATE`.
   */
  writeBatch(statements: readonly IStatusStatement[]): Promise<number[]> {
    return this.attempt(() => {
      this.connection.exec('BEGIN IMMEDIATE');
      try {
        const changedRows = statements.map(({ sql, values }) =>
          Number(this.prepareOne(sql).run(...values).changes),
        );
        this.connection.exec('COMMIT');
        return changedRows;
      } catch (error) {
        // SQLite has already rolled back by itself after some failures, a full disk among them.
        if (this.connection.isTransaction) this.connection.exec('ROLLBACK');
        throw error;
      }
    });
  }

  /**
   * @inheritdoc
   *
   * @remarks
   * The copy is made in a folder beside the database, which only this user can open, and deleted once it is read.
   */
  backUp(): Promise<Uint8Array> {
    return this.withCopyFile((copyPath) => readFile(copyPath));
  }

  /** @inheritdoc */
  useCopy<TResult>(use: (pieces: AsyncIterable<Uint8Array>) => Promise<TResult>): Promise<TResult> {
    return this.withCopyFile((copyPath) =>
      use({ [Symbol.asyncIterator]: () => readPieces(copyPath) }),
    );
  }

  /** @inheritdoc */
  keepCopyOfSchema(): Promise<string> {
    return this.withCopyFile(async (copyPath) => {
      // The copy says which schema it has: another server may have upgraded the database since anybody looked.
      const version = await readSchemaVersion({
        readAll: (query) => this.readCopy(copyPath, query),
      });
      const keptPath = `${this.filePath}.schema-${String(version)}`;
      await chmod(copyPath, 0o600);
      await rename(copyPath, keptPath);
      return keptPath;
    });
  }

  /**
   * @inheritdoc
   *
   * @remarks
   * Nothing else in this process runs meanwhile: 3.5 seconds for a file of 210 MB (2026-12-31).
   */
  clearDeletedOnce(): Promise<void> {
    return this.attempt(() => {
      const { user_version: version } = this.connection.prepare('PRAGMA user_version').get() ?? {};
      if (version === clearedFileVersion) return;
      this.connection.exec(`VACUUM; PRAGMA user_version = ${String(clearedFileVersion)}`);
      // Until then the main file still has the old pages.
      this.connection.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();
    });
  }

  /** @inheritdoc */
  close(): void {
    this.connection.close();
  }

  /**
   * Prepares a text that is one statement.
   *
   * @param sql - the text.
   * @returns the prepared statement.
   * @throws {Error} when more follows the statement: SQLite prepares the first one and drops the rest without a word. It
   *   keeps the part it took as the statement's source, so it is SQLite that says where a statement ends.
   */
  private prepareOne(sql: string): NodeSqlite.StatementSync {
    const statement = this.connection.prepare(sql);
    if (sql.slice(statement.sourceSQL.length).trim() !== '') {
      throw new Error(`One statement at a time, and this is more: ${sql}`);
    }
    return statement;
  }

  /**
   * Makes a checked copy for as long as some work takes.
   *
   * @param use - the work on the copy's file.
   * @returns what the work gives.
   */
  private async withCopyFile<TResult>(
    use: (copyPath: string) => Promise<TResult>,
  ): Promise<TResult> {
    const copyFolder = await mkdtemp(`${this.filePath}${copyFolderMark}`);
    try {
      await deleteLeftCopies(this.filePath, copyFolder);
      const copyPath = join(copyFolder, 'copy.sqlite');
      await this.copySnapshot(copyPath);
      this.assertWhole(copyPath);
      this.dropLeases(copyPath);
      return await use(copyPath);
    } catch (error) {
      throw toFailure(this.filePath, error);
    } finally {
      await rm(copyFolder, { recursive: true, force: true });
    }
  }

  /** Reads from a finished copy, which nobody else has open. */
  private readCopy<TRow>(copyPath: string, { sql, values }: IStatusStatement): Promise<TRow[]> {
    const copy = new this.sqlite.DatabaseSync(copyPath);
    try {
      return Promise.resolve(copy.prepare(sql).all(...values) as TRow[]);
    } finally {
      copy.close();
    }
  }

  /**
   * Copies the database as it is at this moment.
   *
   * @param copyPath - the file to write.
   * @remarks
   * It reads through a second connection that holds one read transaction, so writers go on and the copy never sees them.
   * On the writing connection, a step that meets an open batch is refused; without the transaction, every write of
   * another connection starts the copy again, and a busy server's might never end.
   */
  private async copySnapshot(copyPath: string): Promise<void> {
    const reader = new this.sqlite.DatabaseSync(this.filePath, {
      readOnly: true,
      timeout: busyTimeoutMs,
    });
    try {
      reader.exec('BEGIN');
      // A transaction takes its snapshot at its first read.
      reader.prepare('SELECT COUNT(*) FROM sqlite_master').get();
      await this.sqlite.backup(reader, copyPath);
    } finally {
      reader.close();
    }
  }

  /**
   * Refuses a copy that is not whole.
   *
   * @param copyPath - the finished copy.
   * @throws {DatabaseUnusableException} when it fails SQLite's full integrity check.
   */
  private assertWhole(copyPath: string): void {
    const copy = new this.sqlite.DatabaseSync(copyPath);
    try {
      const damage = findDamage(copy, 'integrity_check');
      if (damage !== null) {
        throw new DatabaseUnusableException(this.filePath, `its copy is damaged (${damage})`);
      }
    } finally {
      copy.close();
    }
  }

  /** Takes the leases out of a finished copy: whoever holds one works on this file, and not on the copy. */
  private dropLeases(copyPath: string): void {
    const copy = new this.sqlite.DatabaseSync(copyPath);
    try {
      const table = copy.prepare("SELECT 1 FROM sqlite_master WHERE name = 'lease'").get();
      if (table !== undefined) copy.exec('DELETE FROM lease');
    } finally {
      copy.close();
    }
  }

  /**
   * Runs synchronous database work as a promise.
   *
   * @param work - the calls to make.
   * @returns what the work returns; rejects with `DatabaseUnusable` when the file failed, else with SQLite's own error.
   */
  private attempt<TResult>(work: () => TResult): Promise<TResult> {
    return new Promise((resolve) => {
      try {
        resolve(work());
      } catch (error) {
        throw toFailure(this.filePath, error);
      }
    });
  }
}

/** @returns whether a version, such as `24.14.1`, comes before {@link minimumNodeVersion}. */
function isOlderThanMinimum(nodeVersion: string): boolean {
  return nodeVersion.localeCompare(minimumNodeVersion, 'en', { numeric: true }) < 0;
}

/**
 * Refuses a path without a file, which SQLite would create.
 *
 * @param filePath - the database file.
 * @throws {DatabaseUnusableException} when there is no file, or it cannot be reached.
 */
async function assertFileExists(filePath: string): Promise<void> {
  try {
    await access(filePath);
  } catch (error) {
    const errorCode = readErrorCode(error);
    const reason =
      errorCode === 'ENOENT'
        ? 'there is no file at that path'
        : `it cannot be reached (${errorCode})`;
    throw new DatabaseUnusableException(filePath, reason);
  }
}

/**
 * Reads which file a path leads to: the number that the file system gives each file, which a renamed file keeps and a copy does
 * not get. A container and its host see the same one.
 *
 * @param filePath - the database file.
 * @returns the number as a text; `undefined` on a file system that has none.
 */
async function readFileId(filePath: string): Promise<string | undefined> {
  const { ino } = await stat(filePath, { bigint: true });
  return ino === 0n ? undefined : String(ino);
}

/** @returns the code of a file system error, such as `ENOENT`. */
function readErrorCode(error: unknown): string {
  return error instanceof Error && 'code' in error ? String(error.code) : 'unknown';
}

/**
 * Creates an empty file that only this user can read, which SQLite takes for a new database; the files it puts beside it
 * get the same mode. A file that exists is left alone and not even opened: on POSIX, closing it would drop the locks
 * another connection of this process holds.
 *
 * @param filePath - the database file.
 */
async function createPrivateFile(filePath: string): Promise<void> {
  try {
    const file = await open(filePath, 'wx', 0o600);
    await file.close();
  } catch (error) {
    const errorCode = readErrorCode(error);
    if (errorCode === 'EEXIST') return;
    const reason =
      errorCode === 'ENOENT' ? 'its folder does not exist' : `it cannot be created (${errorCode})`;
    throw new DatabaseUnusableException(filePath, reason);
  }
}

/**
 * Opens a connection, which reads and writes nothing yet.
 *
 * @param sqlite - the loaded `node:sqlite`.
 * @param filePath - the database file.
 * @returns the connection.
 */
function connect(sqlite: typeof NodeSqlite, filePath: string): NodeSqlite.DatabaseSync {
  try {
    return new sqlite.DatabaseSync(filePath, {
      timeout: busyTimeoutMs,
      enableForeignKeyConstraints: true,
    });
  } catch (error) {
    throw toFailure(filePath, error);
  }
}

/**
 * Gives a connection the adapter's settings and proves that the file is whole and can be written.
 *
 * @param connection - the open file.
 * @param filePath - the database file.
 */
function prepareConnection(connection: NodeSqlite.DatabaseSync, filePath: string): void {
  const journalMode = connection.prepare('PRAGMA journal_mode = WAL').get()?.journal_mode;
  if (journalMode !== 'wal') {
    throw new DatabaseUnusableException(filePath, 'its disk does not support WAL mode');
  }
  // Each connection has to ask for `secure_delete`, and `FAST` would leave the free pages as they are
  // (https://www.sqlite.org/pragma.html#pragma_secure_delete, retrieved 2026-12-30).
  connection.exec('PRAGMA synchronous = FULL; PRAGMA secure_delete = ON');
  const damage = findDamage(connection, 'quick_check');
  if (damage !== null) {
    throw new DatabaseUnusableException(filePath, `it is damaged (${damage})`);
  }
  connection.exec('BEGIN IMMEDIATE; ROLLBACK');
}

/**
 * Runs one of SQLite's checks of a whole file.
 *
 * @param connection - the open file.
 * @param check - `quick_check`, or `integrity_check`, which also compares the indexes with their tables.
 * @returns the first problem, or `null` when there is none.
 */
function findDamage(
  connection: NodeSqlite.DatabaseSync,
  check: 'quick_check' | 'integrity_check',
): string | null {
  const answer = String(connection.prepare(`PRAGMA ${check}(1)`).get()?.[check]);
  return answer === 'ok' ? null : answer;
}

/**
 * Turns SQLite's error into the one a caller gets.
 *
 * @param filePath - the database file.
 * @param error - what a call threw.
 * @returns `DatabaseUnusable` when the error is about the file as a whole, else the error itself.
 */
function toFailure(filePath: string, error: unknown): unknown {
  const reason = describeUnusableDatabase(error);
  return reason === null ? error : new DatabaseUnusableException(filePath, reason);
}
