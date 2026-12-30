import { mkdir, mkdtemp, readdir, rename, rm, rmdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';

import type { ITurnOwner } from '../interfaces/i-turn-owner.js';
import { accessWhenFree, hasErrorCode, retryDelayMs } from './file-access.function.js';

/** The folder this service works in, inside the published folder, because a rename works only on one disk. */
const controlFolderName = '.stainlex-publish';

/** The folder whose owner may change the published folder. */
const turnName = 'turn';

/** How the name of a prepared folder begins. */
const preparedPrefix = 'write-';

/** What a rename onto another writer's turn answers: the first two on Linux and macOS, the others on Windows. */
const turnTakenCodes = ['EEXIST', 'ENOTEMPTY', 'EACCES', 'EBUSY', 'EPERM'];

/** After this many looks at one unchanged owner, about three seconds, it is taken for dead. */
const looksBeforeTakingAway = 300;

/** How often a turn is asked for before the write fails: over half a minute, in which others may go first. */
const mostLooks = 3000;

/** What a new file is made with; the system takes from it what this user does not give. */
const readableByAll = 0o666;

/** The bytes of a new file, whole or in pieces. */
type FileBody = Uint8Array | AsyncIterable<Uint8Array>;

/** How often a write starts again after it lost its turn. */
const mostRounds = 5;

/** A prepared folder this much older than a new one belongs to a writer that died. */
const abandonedAfterMs = 3_600_000;

/**
 * Changes the files of one folder, one change at a time, whichever process makes it (F50, design part 1 §5.1).
 *
 * @remarks
 * Node has no file lock, and a lock file has two faults: a dead writer leaves it behind, and one that was only slow
 * writes after its lock was taken away. Here the lock and the new file are one thing, so neither can happen:
 *
 * 1. The new file is written to a folder of its own, under a name nobody else has.
 * 2. That folder is renamed to `turn`. This works only when there is no `turn`, or an empty one, so one writer gets it.
 * 3. The writer checks its condition, then renames its file from `turn` to its place. That one step publishes the file.
 *
 * A writer that waits long enough takes the owner for dead and deletes the owner's file from `turn`. If the owner was
 * only slow, step 3 then finds no file to rename, changes nothing, and it starts again.
 */
export class FolderChangeService {
  private readonly controlFolder: string;

  /** Settles when the last change asked of this object is done, so that its own changes never compete. */
  private lastChange: Promise<void> = Promise.resolve();

  private isCleared = false;

  /** @param folder - the published folder's absolute path; the first change creates it. */
  constructor(private readonly folder: string) {
    this.controlFolder = join(folder, controlFolderName);
  }

  /**
   * Puts a whole file in its place, if a condition holds at that moment.
   *
   * @param path - the file's absolute path, inside the folder.
   * @param body - the bytes to keep, or their pieces, which may be asked for again from the start.
   * @param isAllowed - checks the condition while no other writer can change anything; it may be asked again.
   * @param mode - who may read the file: everybody the system lets, unless a caller says otherwise.
   * @returns whether the file was written; rejects, with the file as it was, when it cannot be.
   */
  replace(
    path: string,
    body: FileBody,
    isAllowed: () => Promise<boolean>,
    mode = readableByAll,
  ): Promise<boolean> {
    return this.runInOrder(async () => {
      for (let round = 1; ; round += 1) {
        const newFile = await this.takeTurn(body, mode);
        try {
          if (!(await isAllowed())) {
            return false;
          }
          await mkdir(dirname(path), { recursive: true });
          await accessWhenFree(() => rename(newFile, path));
          return true;
        } catch (error) {
          const isTurnLost = hasErrorCode(error, ['ENOENT']);
          if (!isTurnLost || round === mostRounds) {
            throw error;
          }
        } finally {
          await this.giveTurnBack(newFile);
        }
      }
    });
  }

  /**
   * Deletes a file, and the folders it leaves empty: a web server answers an empty folder with "forbidden".
   *
   * @remarks
   * Unlike {@link replace}, a delete cannot notice that its turn was taken away. One that stands still for seconds just
   * before it deletes can delete a file that was written meanwhile.
   *
   * @param path - the file's absolute path, inside the folder; a missing file is not an error.
   */
  remove(path: string): Promise<void> {
    return this.runInOrder(async () => {
      const marker = await this.takeTurn(new Uint8Array(), readableByAll);
      try {
        await accessWhenFree(() => rm(path, { force: true }));
        await this.removeEmptyFolders(dirname(path));
      } finally {
        await this.giveTurnBack(marker);
      }
    });
  }

  /** Runs a change after those this object was asked for before. */
  private runInOrder<T>(change: () => Promise<T>): Promise<T> {
    const outcome = this.lastChange.then(change);
    this.lastChange = outcome.then(
      () => undefined,
      () => undefined,
    );
    return outcome;
  }

  /**
   * Waits until this writer alone may change the folder.
   *
   * @param body - what its new file holds.
   * @param mode - who may read it.
   * @returns the path of the new file, in `turn`.
   */
  private async takeTurn(body: FileBody, mode: number): Promise<string> {
    const prepared = await this.prepare(body, mode);
    const turn = join(this.controlFolder, turnName);
    let owner: ITurnOwner = { name: null, looks: 0 };
    for (let looks = 1; ; looks += 1) {
      const refusal = await this.findRenameRefusal(prepared, turn);
      if (refusal === null) {
        return join(turn, basename(prepared));
      }
      if (looks === mostLooks || !hasErrorCode(refusal, turnTakenCodes)) {
        await rm(prepared, { recursive: true, force: true });
        throw refusal;
      }
      owner = await this.waitForOwner(turn, owner);
    }
  }

  /**
   * Looks whose turn it is and waits a moment. An owner that is not there, or was seen too often, has its turn ended.
   *
   * @param turn - the path of `turn`.
   * @param lastSeen - what the look before gave.
   * @returns what this look gives.
   */
  private async waitForOwner(turn: string, lastSeen: ITurnOwner): Promise<ITurnOwner> {
    const name = await this.readOwner(turn);
    const looks = name === lastSeen.name ? lastSeen.looks + 1 : 1;
    if (name === null) {
      await rmdir(turn).catch(() => undefined);
    } else if (looks >= looksBeforeTakingAway) {
      await this.giveTurnBack(join(turn, name));
    }
    await setTimeout(retryDelayMs);
    return { name, looks };
  }

  /** Writes the new file to a folder of its own; both have one name, which nobody else has. */
  private async prepare(body: FileBody, mode: number): Promise<string> {
    await mkdir(this.controlFolder, { recursive: true });
    const prepared = await mkdtemp(join(this.controlFolder, preparedPrefix));
    try {
      await this.clearAbandoned(prepared);
      // On the disk before the rename, so that a power cut cannot leave a file that has its name and not its bytes.
      await writeFile(join(prepared, basename(prepared)), body, { flush: true, mode });
      return prepared;
    } catch (error) {
      await rm(prepared, { recursive: true, force: true });
      throw error;
    }
  }

  /** @returns the error of a rename; `null` when it worked. */
  private async findRenameRefusal(from: string, to: string): Promise<Error | null> {
    try {
      await rename(from, to);
      return null;
    } catch (error) {
      return error instanceof Error ? error : new Error(String(error));
    }
  }

  /** @returns the name of the file in `turn`, which is its owner's; `null` when there is no owner. */
  private async readOwner(turn: string): Promise<string | null> {
    try {
      return (await readdir(turn))[0] ?? null;
    } catch {
      // Gone since the rename was refused, or on Windows about to go.
      return null;
    }
  }

  /**
   * Ends a turn. It never ends a later one: only the owner's own file is deleted, and `turn` goes only when it is empty.
   * A failure is no error, since a turn that stays behind is taken away by the next writer.
   */
  private async giveTurnBack(ownerFile: string): Promise<void> {
    await rm(ownerFile, { force: true }).catch(() => undefined);
    await rmdir(dirname(ownerFile)).catch(() => undefined);
  }

  /** Deletes the folders from this one up to the published folder, until one is not empty. */
  private async removeEmptyFolders(start: string): Promise<void> {
    let current = start;
    try {
      while (current !== this.folder) {
        await rmdir(current);
        current = dirname(current);
      }
    } catch {
      // It holds other files, or a program has it open. An empty folder that stays behind does no harm.
    }
  }

  /**
   * Deletes what writers that died had prepared, once for each object. Ages are measured against the folder just made, so
   * they come from the disk's own clock.
   */
  private async clearAbandoned(prepared: string): Promise<void> {
    if (this.isCleared) {
      return;
    }
    this.isCleared = true;
    const { mtimeMs: now } = await stat(prepared);
    const names = await readdir(this.controlFolder);
    for (const name of names.filter((candidate) => candidate.startsWith(preparedPrefix))) {
      const path = join(this.controlFolder, name);
      const madeAt = await stat(path).then(
        ({ mtimeMs }) => mtimeMs,
        // Another writer has just used it.
        () => now,
      );
      if (now - madeAt > abandonedAfterMs) {
        await rm(path, { recursive: true, force: true }).catch(() => undefined);
      }
    }
  }
}
