import { createHash } from 'node:crypto';
import { access, mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';

/** How many hex digits of a text's SHA-256 name its revision. */
const revisionLength = 32;

/** Stands for the revision of a missing file in the name of a claim. */
const missingRevision = 'missing';

/** The errors Windows gives for a file or folder that another process has open. */
const heldOpenCodes: readonly unknown[] = ['EPERM', 'EACCES', 'EBUSY'];

/** Whether a file system error may pass by itself. */
function isHeldOpen(error: unknown): boolean {
  return error instanceof Error && 'code' in error && heldOpenCodes.includes(error.code);
}

/** Whether a file system error is the one a missing file or folder gives. */
function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/** What a write that did not happen answers. */
const refuse = (problem: string, isConflict: boolean): IMonitorStateWriteOutcome => ({
  isWritten: false,
  problem,
  isConflict,
});

/**
 * The revision of a file's text, as an object store's ETag is: a file system gives a file none.
 *
 * @param text - the file's text.
 * @returns the start of its SHA-256 in hex.
 */
export function toFileRevision(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, revisionLength);
}

/** The revision of the file as it is now; `null` when it is missing. */
async function readRevision(path: string): Promise<string | null> {
  try {
    return toFileRevision(await readFile(path, 'utf8'));
  } catch (error) {
    if (isMissing(error)) {
      return null;
    }
    throw error;
  }
}

/**
 * Claims a write: makes a folder that holds the new text, whole, in a file named by its revision, unless another writer
 * has made it.
 *
 * @returns whether this writer made it; rejects when no writer could.
 */
async function claimWrite(claimPath: string, text: string): Promise<boolean> {
  const newRevision = toFileRevision(text);
  const temporaryPath = `${claimPath}.${newRevision}.tmp`;
  try {
    await mkdir(temporaryPath, { recursive: true });
    await writeFile(join(temporaryPath, newRevision), text, 'utf8');
    await rename(temporaryPath, claimPath);
    return true;
  } catch (error) {
    const isTaken = await access(claimPath).then(
      () => true,
      () => false,
    );
    if (isTaken) {
      return false;
    }
    throw error;
  } finally {
    await rm(temporaryPath, { recursive: true, force: true }).catch(() => undefined);
  }
}

/**
 * Renames the claimed text over the file while the file has the revision the claim follows, and gives the claim up.
 *
 * @returns whether the file still had that revision; rejects when the text cannot be renamed.
 */
async function finishClaimedWrite(
  path: string,
  claimPath: string,
  revision: string | null,
): Promise<boolean> {
  // Read before the file is looked at: a claim that a late writer makes after this holds another name, so the rename
  // below fails rather than put that writer's text over a newer one.
  const [claimedRevision] = await readdir(claimPath);
  const isUnchanged = claimedRevision !== undefined && (await readRevision(path)) === revision;
  if (isUnchanged) {
    await rename(join(claimPath, claimedRevision), path);
  }
  await rm(claimPath, { recursive: true, force: true }).catch(() => undefined);
  return isUnchanged;
}

/**
 * Replaces a file only while it still has the revision read, so that of two processes writing at once one succeeds and
 * the other reads again.
 *
 * @remarks
 * A file system has no conditional write. So the right to follow a revision is a folder of its own beside the file,
 * `<path>.<revision>.claim`, that holds the new text: renaming a folder into place fails while another holds that name.
 * The text is then renamed over the file. When a process dies between the two, the next writer of that revision finds the
 * folder and finishes the write, so what the dead one counted is kept and no lock is left behind. The text's file is named
 * by its revision, so however many processes write at once, one never moves a text it did not mean to. A hard link would do on
 * Linux; on Windows a file made by one cannot always be replaced again.
 *
 * @param path - the file; its folder is created when missing.
 * @param text - the new text.
 * @param revision - the revision read, or `null` when the file was missing: then it must still be missing.
 * @returns written, with the new revision; else `isConflict` when another writer was there or the file is in use, or
 *   the problem. Never rejects.
 */
export async function replaceFileAtRevision(
  path: string,
  text: string,
  revision: string | null,
): Promise<IMonitorStateWriteOutcome> {
  const claimPath = `${path}.${revision ?? missingRevision}.claim`;
  let isOwnClaim: boolean;
  try {
    await mkdir(dirname(path), { recursive: true });
    isOwnClaim = await claimWrite(claimPath, text);
  } catch (error) {
    // The other writer finished between the two looks at its claim, or Windows holds a file open for a moment, as a virus
    // scanner does: both are worth another try, and anything else is a problem.
    const isChanged = (await readRevision(path).catch(() => revision)) !== revision;
    return refuse(describeError(error), isChanged || isHeldOpen(error));
  }
  try {
    const isUnchanged = await finishClaimedWrite(path, claimPath, revision);
    return isOwnClaim && isUnchanged
      ? { isWritten: true, problem: null, isConflict: false, revision: toFileRevision(text) }
      : refuse('it changed since it was read', true);
  } catch (error) {
    // Another writer finished this write, or has the file open: reading it again tells which.
    return refuse(describeError(error), true);
  }
}
