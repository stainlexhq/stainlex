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
