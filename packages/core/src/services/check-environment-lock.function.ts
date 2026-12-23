import { createHash, randomUUID } from 'node:crypto';
import { open, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import {
  checkEnvironmentKeyLength,
  checkEnvironmentLockName,
  checkEnvironmentLockPollMs,
  checkEnvironmentStaleLockMs,
  checkEnvironmentStartTimeCacheMs,
  checkEnvironmentStartTimeToleranceMs,
  checkEnvironmentTakeoverName,
} from '../constants/python-check-environment.constant.js';
import type { ICheckEnvironmentLockOwner } from '../interfaces/i-check-environment-lock-owner.js';
import type {
  IStaleCheckEnvironmentLock,
  StartTimeCache,
} from '../interfaces/i-stale-check-environment-lock.js';
import type { IProcessReading } from '../interfaces/i-process-reading.js';
import {
  readOwnProcessStart,
  readOwnProcessTicks,
  readProcessReading,
} from './process-start-time.function.js';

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
 * - A lock whose owner ran on this machine and whose process is gone is stale at once (a hard-killed build), and
 *   so is one whose PID now belongs to another process (its recorded start time differs from the live one's; where
 *   no start time can be read, it is stale after {@link checkEnvironmentStaleLockMs}). One whose owner cannot be
 *   checked (another host, or an unreadable file) is stale after {@link checkEnvironmentStaleLockMs}.
 * - A stale lock is taken over under a takeover file created exclusively and holding its owner, after checking the
 *   lock still holds the same stale owner, so of any number of waiters only one takes it, and no waiter deletes
 *   another's lock or live takeover file (`takeOver`).
 * - An unreadable stale lock is taken over only while the file is still the one found stale: its identity (inode,
 *   size and modification time; without the inode on Windows) is compared, not a token it does not have.
 * - Each successful hold removes the takeover files a crash left behind (`sweepLeftoverTakeoverFiles`).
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
    processStart: readOwnProcessStart(),
    processTicks: await readOwnProcessTicks(),
  };
  const startTimes: StartTimeCache = new Map();
  let hasAnnouncedWait = false;
  while (!(await tryAcquire(directory, owner, startTimes))) {
    if (!hasAnnouncedWait) {
      hasAnnouncedWait = true;
      onWaiting();
    }
    await delay(checkEnvironmentLockPollMs);
  }
  return (): Promise<void> => releaseLock(lockPath, owner.token);
}

/**
 * Makes one attempt to take the lock: free, or stale and taken over; then clears the leftovers of earlier crashes.
 *
 * @param directory - the environment's folder.
 * @param owner - this hold.
 * @param startTimes - the start times read so far in this acquire call.
 * @returns `true` when this hold now has the lock; `false` when another hold has it or is taking it over.
 */
async function tryAcquire(
  directory: string,
  owner: ICheckEnvironmentLockOwner,
  startTimes: StartTimeCache,
): Promise<boolean> {
  const lockPath = join(directory, checkEnvironmentLockName);
  let isAcquired = await tryCreateExclusive(lockPath, owner);
  if (!isAcquired) {
    const holder = await readOwner(lockPath);
    const unreadableIdentity = holder === null ? await readFileIdentity(lockPath) : null;
    isAcquired =
      (await isStale(lockPath, holder, checkEnvironmentStaleLockMs, startTimes)) &&
      (await takeOver(directory, { holder, unreadableIdentity }, owner, startTimes));
  }
  if (isAcquired) {
    await sweepLeftoverTakeoverFiles(directory, owner);
  }
  return isAcquired;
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
    hasField(value, 'pid', 'number', false) &&
    hasField(value, 'host', 'string', false) &&
    hasField(value, 'token', 'string', false) &&
    hasField(value, 'processStart', 'number', true) &&
    hasField(value, 'processTicks', 'string', true)
  );
}

/** Tells whether an object has a field of one type, which may also be `null` where it is nullable. */
function hasField(
  value: object,
  key: string,
  type: 'number' | 'string',
  isNullable: boolean,
): boolean {
  const field: unknown = Reflect.get(value, key);
  return Reflect.has(value, key) && (typeof field === type || (isNullable && field === null));
}

/**
 * Tells whether a held lock (or takeover file) was left by a process that is gone.
 *
 * @param path - the file.
 * @param holder - its owner, or `null` when it could not be read.
 * @param ageLimitMs - how old the file may be when its owner cannot be checked.
 * @returns `true` for a dead process on this machine, one whose PID another process now has, or a file older than
 *   its age limit when the owner cannot be checked.
 */
async function isStale(
  path: string,
  holder: ICheckEnvironmentLockOwner | null,
  ageLimitMs: number,
  startTimes: StartTimeCache,
): Promise<boolean> {
  if (holder !== null && holder.host === hostname()) {
    return !isProcessAlive(holder.pid) || (await isPidReused(path, holder, ageLimitMs, startTimes));
  }
  return isOlderThan(path, ageLimitMs);
}

/**
 * Reads what identifies a holder's live process, reusing a read of the same hold for
 * {@link checkEnvironmentStartTimeCacheMs}.
 *
 * @remarks
 * Keyed by the hold's token, never by the PID alone: a new hold on a reused PID is a new key and is read afresh,
 * and an older entry is read again, so a PID reused after a read is noticed within that time. A hold of this very
 * process needs no read: its own identity is known.
 */
async function readCachedReading(
  holder: ICheckEnvironmentLockOwner,
  startTimes: StartTimeCache,
): Promise<IProcessReading> {
  if (holder.pid === process.pid) {
    return { startTimeMs: readOwnProcessStart(), ticks: await readOwnProcessTicks() };
  }
  const cached = startTimes.get(holder.token);
  if (cached !== undefined && Date.now() - cached.readAtMs < checkEnvironmentStartTimeCacheMs) {
    return cached.reading;
  }
  const reading = readProcessReading(holder.pid);
  startTimes.set(holder.token, { readAtMs: Date.now(), reading });
  return reading;
}

/**
 * Tells whether a live process on this machine is not the one that wrote a file: its PID was reused.
 *
 * @param path - the file.
 * @param holder - its owner, whose PID is alive.
 * @param ageLimitMs - how old the file may be before it is stale when an identity is missing.
 * @returns `true` when the recorded identity differs from the live process's: the exact Linux ticks, else the start
 *   time by more than {@link checkEnvironmentStartTimeToleranceMs}. When either side cannot be read, whether the
 *   file is older than its age limit (a bounded hold).
 */
async function isPidReused(
  path: string,
  holder: ICheckEnvironmentLockOwner,
  ageLimitMs: number,
  startTimes: StartTimeCache,
): Promise<boolean> {
  if (holder.processTicks === null && holder.processStart === null) {
    return isOlderThan(path, ageLimitMs);
  }
  const live = await readCachedReading(holder, startTimes);
  if (holder.processTicks !== null) {
    return live.ticks === null ? isOlderThan(path, ageLimitMs) : live.ticks !== holder.processTicks;
  }
  if (holder.processStart === null || live.startTimeMs === null) {
    return isOlderThan(path, ageLimitMs);
  }
  return Math.abs(live.startTimeMs - holder.processStart) > checkEnvironmentStartTimeToleranceMs;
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
 * Reads what identifies one file's incarnation: its inode (not on Windows, where it is unreliable), size and
 * modification time.
 *
 * @returns the identity, or `null` when the file is gone.
 */
async function readFileIdentity(path: string): Promise<string | null> {
  const fileStats = await stat(path).catch(() => null);
  if (fileStats === null) {
    return null;
  }
  const inode =
    process.platform === 'win32' || fileStats.ino === 0 ? '' : `${String(fileStats.ino)}:`;
  return `${inode}${String(fileStats.size)}:${String(fileStats.mtimeMs)}`;
}

/**
 * Removes the takeover files a crash left behind: a crash between replacing a lock and cleaning up leaves its
 * chain for good, because a later takeover names its files after the new dead owner.
 *
 * @param directory - the environment's folder.
 * @param owner - this hold, whose own first takeover file (a waiter's, once this hold is stale) is kept.
 * @remarks
 * Runs once this hold has the lock, so no takeover of an earlier lock can be in progress: every file older than
 * {@link checkEnvironmentStaleLockMs} that is not this lock's own is a leftover. Housekeeping only, so a failure to
 * list or delete is ignored.
 */
async function sweepLeftoverTakeoverFiles(
  directory: string,
  owner: ICheckEnvironmentLockOwner,
): Promise<void> {
  const keptPath = resolveTakeoverPath(directory, `lock:${owner.token}`);
  const names = await readdir(directory).catch(() => []);
  const leftovers = names
    .filter((name) => name.startsWith(`${checkEnvironmentTakeoverName}.`))
    .map((name) => join(directory, name))
    .filter((path) => path !== keptPath);
  await Promise.all(
    leftovers.map(async (path) => {
      if (await isOlderThan(path, checkEnvironmentStaleLockMs)) {
        await rm(path, { force: true }).catch(() => undefined);
      }
    }),
  );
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
 * @param stale - what the lock was when found stale.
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
  stale: IStaleCheckEnvironmentLock,
  owner: ICheckEnvironmentLockOwner,
  startTimes: StartTimeCache,
): Promise<boolean> {
  const takeoverPaths = await claimTakeover(directory, stale.holder, owner, startTimes);
  if (takeoverPaths === null) {
    return false;
  }
  const lockPath = join(directory, checkEnvironmentLockName);
  const isStillStale = await isSameStaleLock(lockPath, stale);
  if (isStillStale) {
    await writeFile(lockPath, JSON.stringify(owner), 'utf8');
  }
  await Promise.all(takeoverPaths.map((path) => rm(path, { force: true })));
  return isStillStale;
}

/**
 * Tells whether the lock is still the stale one found: the same owner's token, or for an unreadable lock the same
 * file (a missing or newly created lock is another one, and an unreadable lock needs a file found at the stale check).
 */
async function isSameStaleLock(
  lockPath: string,
  stale: IStaleCheckEnvironmentLock,
): Promise<boolean> {
  if (stale.holder !== null) {
    return (await readOwner(lockPath))?.token === stale.holder.token;
  }
  return (
    stale.unreadableIdentity !== null &&
    (await readOwner(lockPath)) === null &&
    (await readFileIdentity(lockPath)) === stale.unreadableIdentity
  );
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
  startTimes: StartTimeCache,
): Promise<readonly string[] | null> {
  const takeoverPaths: string[] = [];
  let subject = `lock:${staleHolder?.token ?? unreadableOwner}`;
  let takeoverPath = resolveTakeoverPath(directory, subject);
  while (!(await tryCreateExclusive(takeoverPath, owner))) {
    const takeoverHolder = await readOwner(takeoverPath);
    if (!(await isStale(takeoverPath, takeoverHolder, checkEnvironmentStaleLockMs, startTimes))) {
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
