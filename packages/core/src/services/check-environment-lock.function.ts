import { randomUUID } from 'node:crypto';
import { open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import {
  checkEnvironmentLockName,
  checkEnvironmentLockPollMs,
  checkEnvironmentStaleLockMs,
  checkEnvironmentStaleTakeoverMs,
  checkEnvironmentTakeoverName,
} from '../constants/python-check-environment.constant.js';
import type { ICheckEnvironmentLockOwner } from '../interfaces/i-check-environment-lock-owner.js';

/**
 * Takes a check environment's lock, waiting while another build holds it (ruling on task 1350, Q4; fix round 1).
 *
 * @param directory - the environment's folder, which exists.
 * @param onWaiting - called once, the first time the lock is found held by a live build.
 * @returns what gives the lock up: it deletes the lock file only while this hold still owns it, and never rejects.
 * @throws the file system's error for anything but a lock that is already held.
 * @remarks
 * - The lock is a file created exclusively (`wx`), holding its owner: this process's ID, the host name and a fresh
 *   token. Of two builds racing for a free lock exactly one wins, on every platform.
 * - A lock whose owner ran on this machine and whose process is gone is stale at once (a hard-killed build); one
 *   whose owner cannot be checked (another host, or an unreadable file) is stale after
 *   {@link checkEnvironmentStaleLockMs}.
 * - A stale lock is taken over under a takeover file created exclusively, after checking the lock still holds the
 *   same stale owner, so of two waiters only one takes it and neither deletes the other's fresh lock.
 * - The wait reads the wall clock and makes a random token, neither of which reaches the output (P3).
 */
export async function acquireCheckEnvironmentLock(
  directory: string,
  onWaiting: () => void,
): Promise<() => Promise<void>> {
  const lockPath = join(directory, checkEnvironmentLockName);
  const owner: ICheckEnvironmentLockOwner = {
    pid: process.pid,
    host: hostname(),
    token: `${String(Date.now())}-${randomUUID()}`,
  };
  const release = (): Promise<void> => releaseLock(lockPath, owner.token);
  let hasAnnouncedWait = false;
  for (;;) {
    if (await tryCreateExclusive(lockPath, owner)) {
      return release;
    }
    const holder = await readOwner(lockPath);
    if (await isStale(lockPath, holder, checkEnvironmentStaleLockMs)) {
      if (await takeOver(directory, holder, owner)) {
        return release;
      }
    } else if (!hasAnnouncedWait) {
      hasAnnouncedWait = true;
      onWaiting();
    }
    await delay(checkEnvironmentLockPollMs);
  }
}

/**
 * Creates a file exclusively, holding an owner, unless it exists.
 *
 * @returns `true` when this call created it, `false` when it already exists.
 * @throws the file system's error for anything but an existing file.
 */
async function tryCreateExclusive(
  path: string,
  owner: ICheckEnvironmentLockOwner,
): Promise<boolean> {
  try {
    const handle = await open(path, 'wx');
    try {
      await handle.writeFile(JSON.stringify(owner), 'utf8');
    } finally {
      await handle.close();
    }
    return true;
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      return false;
    }
    throw error;
  }
}

/**
 * Reads a lock's owner.
 *
 * @returns the owner, or `null` when the file is gone, half-written or not an owner.
 */
async function readOwner(path: string): Promise<ICheckEnvironmentLockOwner | null> {
  try {
    const parsed: unknown = JSON.parse(await readFile(path, 'utf8'));
    return isOwner(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/** Narrows parsed JSON to a lock owner. */
function isOwner(value: unknown): value is ICheckEnvironmentLockOwner {
  return (
    typeof value === 'object' &&
    value !== null &&
    'pid' in value &&
    typeof value.pid === 'number' &&
    'host' in value &&
    typeof value.host === 'string' &&
    'token' in value &&
    typeof value.token === 'string'
  );
}

/**
 * Tells whether a held lock (or takeover file) was left by a process that is gone.
 *
 * @param path - the file.
 * @param holder - its owner, or `null` when it could not be read.
 * @param ageLimitMs - how old the file may be when its owner cannot be checked.
 * @returns `true` for a dead process on this machine, or a file older than its age limit.
 */
async function isStale(
  path: string,
  holder: ICheckEnvironmentLockOwner | null,
  ageLimitMs: number,
): Promise<boolean> {
  if (holder !== null && holder.host === hostname()) {
    return !isProcessAlive(holder.pid);
  }
  return isOlderThan(path, ageLimitMs);
}

/**
 * Tells whether a process on this machine is running.
 *
 * @param pid - its ID.
 * @returns `true` when it exists, even when this process may not signal it (`EPERM`).
 */
function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error instanceof Error && 'code' in error && error.code === 'EPERM';
  }
}

/** Tells whether a file was last written longer ago than an age; a missing file is not. */
async function isOlderThan(path: string, ageMs: number): Promise<boolean> {
  const fileStats = await stat(path).catch(() => null);
  return fileStats !== null && Date.now() - fileStats.mtimeMs > ageMs;
}

/**
 * Replaces a stale lock with this hold's, under the takeover file.
 *
 * @param directory - the environment's folder.
 * @param staleHolder - the owner the lock held when it was found stale.
 * @param owner - this hold.
 * @returns `true` when this call took the lock over.
 * @remarks
 * A takeover file left by a waiter that died mid-takeover is deleted, and this call returns `false` so the waiter
 * polls again and re-checks the lock from the start. Two waiters may both delete the same dead takeover file: the
 * second deletion finds nothing and is ignored (`force`). Neither creates a takeover file in the same poll, so a
 * fresh one can only be deleted if a third waiter creates it in the instant between another's check and deletion;
 * even then that third waiter re-reads the lock's owner before replacing it.
 */
async function takeOver(
  directory: string,
  staleHolder: ICheckEnvironmentLockOwner | null,
  owner: ICheckEnvironmentLockOwner,
): Promise<boolean> {
  const takeoverPath = join(directory, checkEnvironmentTakeoverName);
  if (!(await tryCreateExclusive(takeoverPath, owner))) {
    const takeoverHolder = await readOwner(takeoverPath);
    if (await isStale(takeoverPath, takeoverHolder, checkEnvironmentStaleTakeoverMs)) {
      await rm(takeoverPath, { force: true });
    }
    return false;
  }
  try {
    const lockPath = join(directory, checkEnvironmentLockName);
    const current = await readOwner(lockPath);
    if (current?.token !== staleHolder?.token) {
      return false;
    }
    await writeFile(lockPath, JSON.stringify(owner), 'utf8');
    return true;
  } finally {
    await rm(takeoverPath, { force: true });
  }
}

/**
 * Gives a lock up, only while this hold still owns it.
 *
 * @param lockPath - the lock file.
 * @param token - this hold's token.
 */
async function releaseLock(lockPath: string, token: string): Promise<void> {
  const holder = await readOwner(lockPath);
  if (holder?.token === token) {
    await rm(lockPath, { force: true }).catch(() => undefined);
  }
}
