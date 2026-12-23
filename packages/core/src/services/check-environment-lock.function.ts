import { createHash, randomUUID } from 'node:crypto';
import { open, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import {
  checkEnvironmentKeyLength,
  checkEnvironmentLockName,
  checkEnvironmentLockPollMs,
  checkEnvironmentStaleLockMs,
  checkEnvironmentTakeoverName,
} from '../constants/python-check-environment.constant.js';
import type { ICheckEnvironmentLockOwner } from '../interfaces/i-check-environment-lock-owner.js';

/** What a takeover subject names for an owner that could not be read. */
const unreadableOwner = 'unreadable';

/**
 * Takes a check environment's lock, waiting while another build holds it (ruling on task 1350, Q4; fix round 1).
 *
 * @param directory - the environment's folder, which exists.
 * @param onWaiting - called once, the first time this call has to wait: the lock is held by a live build, or a live
 *   waiter is taking a stale one over.
 * @returns what gives the lock up: it deletes the lock file only while this hold still owns it, and never rejects.
 * @throws the file system's error for anything but a lock that is already held.
 * @remarks
 * - The lock is a file created exclusively (`wx`), holding its owner: this process's ID, the host name and a fresh
 *   token. Of two builds racing for a free lock exactly one wins, on every platform.
 * - A lock whose owner ran on this machine and whose process is gone is stale at once (a hard-killed build); one
 *   whose owner cannot be checked (another host, or an unreadable file) is stale after
 *   {@link checkEnvironmentStaleLockMs}.
 * - A stale lock is taken over under a takeover file created exclusively and holding its owner, after checking the
 *   lock still holds the same stale owner, so of any number of waiters only one takes it, and no waiter deletes
 *   another's lock or live takeover file (`takeOver`).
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
    const isStaleLock = await isStale(lockPath, holder, checkEnvironmentStaleLockMs);
    if (isStaleLock && (await takeOver(directory, holder, owner))) {
      return release;
    }
    if (!hasAnnouncedWait) {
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
 * Names the takeover file for one subject.
 *
 * @param directory - the environment's folder.
 * @param subject - what is taken over: the stale lock's owner, then each dead takeover owner in turn.
 * @returns `check.lock.takeover.<hash of the subject>` in the folder.
 */
export function resolveTakeoverPath(directory: string, subject: string): string {
  const key = createHash('sha256')
    .update(subject)
    .digest('hex')
    .slice(0, checkEnvironmentKeyLength);
  return join(directory, `${checkEnvironmentTakeoverName}.${key}`);
}

/**
 * Replaces a stale lock with this hold's, under a takeover file this call created and owns.
 *
 * @param directory - the environment's folder.
 * @param staleHolder - the owner the lock held when it was found stale.
 * @param owner - this hold.
 * @returns `true` when this call took the lock over; `false` when a live waiter is taking it over, or the lock
 *   changed, so the caller polls again.
 * @remarks
 * - The first takeover file is named for the stale lock's owner. A takeover file whose owner is gone (by
 *   {@link isStale}, the lock's own rule) is never deleted while waiters may read it: every waiter moves to the
 *   name derived from that dead owner's token, the same name for all of them, and races for it exclusively. A
 *   live owner's file is never touched; the waiter only polls again.
 * - Only the owner of a takeover file replaces the lock, after re-reading it under that file, and only while it
 *   still holds the stale owner. Once the lock no longer does, the owner deletes its own file and the dead owners'
 *   files it passed: nothing can take that stale lock over any more.
 */
async function takeOver(
  directory: string,
  staleHolder: ICheckEnvironmentLockOwner | null,
  owner: ICheckEnvironmentLockOwner,
): Promise<boolean> {
  const takeoverPaths = await claimTakeover(directory, staleHolder, owner);
  if (takeoverPaths === null) {
    return false;
  }
  const lockPath = join(directory, checkEnvironmentLockName);
  const isStillStale = (await readOwner(lockPath))?.token === staleHolder?.token;
  if (isStillStale) {
    await writeFile(lockPath, JSON.stringify(owner), 'utf8');
  }
  await Promise.all(takeoverPaths.map((path) => rm(path, { force: true })));
  return isStillStale;
}

/**
 * Creates the first free takeover file of a stale lock, passing over every one whose owner is gone.
 *
 * @param directory - the environment's folder.
 * @param staleHolder - the owner the lock held when it was found stale.
 * @param owner - this hold, recorded in the file it creates.
 * @returns the dead owners' files passed over, then the one this call created; `null` when a live owner holds one.
 */
async function claimTakeover(
  directory: string,
  staleHolder: ICheckEnvironmentLockOwner | null,
  owner: ICheckEnvironmentLockOwner,
): Promise<readonly string[] | null> {
  const takeoverPaths: string[] = [];
  let subject = `lock:${staleHolder?.token ?? unreadableOwner}`;
  let takeoverPath = resolveTakeoverPath(directory, subject);
  while (!(await tryCreateExclusive(takeoverPath, owner))) {
    const takeoverHolder = await readOwner(takeoverPath);
    if (!(await isStale(takeoverPath, takeoverHolder, checkEnvironmentStaleLockMs))) {
      return null;
    }
    takeoverPaths.push(takeoverPath);
    subject = `takeover:${takeoverHolder?.token ?? unreadableOwner}:${subject}`;
    takeoverPath = resolveTakeoverPath(directory, subject);
  }
  return [...takeoverPaths, takeoverPath];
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
