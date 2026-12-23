import type { ICheckEnvironmentLockOwner } from './i-check-environment-lock-owner.js';

/**
 * A check environment's lock as it was found stale (M18 task 1358): whoever takes it over replaces it only while it
 * is still this one.
 */
export interface IStaleCheckEnvironmentLock {
  /** The owner the lock held, or `null` when it could not be read. */
  holder: ICheckEnvironmentLockOwner | null;
  /** For an unreadable lock, the identity of the file as found (inode, size, modification time); else `null`. */
  unreadableIdentity: string | null;
}

/** One start time read of a hold's process. */
export interface IStartTimeRead {
  /** When it was read, in milliseconds since the epoch. */
  readAtMs: number;
  /** The read, in flight or done: the start in milliseconds since the epoch, or `null` when unreadable. */
  startTime: Promise<number | null>;
}

/** The start times read in one acquire call, by hold token: a PID is not a process, a hold is. */
export type StartTimeCache = Map<string, IStartTimeRead>;
