/**
 * The flag that lets an import move and delete files git cannot restore (M19 design §3.3).
 *
 * @remarks
 * The maintainer's ruling N1 (2026-12-25), after cargo's flag of the same name. Every message and the
 * CLI option read it from here.
 */
export const importAllowDirtyFlag = '--allow-dirty';

/**
 * Where `--allow-dirty` copies every file the import moves, deletes or overwrites before it changes it,
 * as a POSIX path from the import's root (design §3.3). `.stainlex/.gitignore` keeps it out of git,
 * and discovery never searches it.
 */
export const importBackupDirectory = '.stainlex/backup';

/**
 * The file that keeps the touched tracked files' index entries (`git ls-files -s -z`) beside the
 * backup, as a POSIX path from the import's root, so the `--allow-dirty` undo puts a staged version back
 * with `git update-index --index-info`. It sits outside the backup folder, so no backed-up file can
 * share its path, and `.stainlex/.gitignore` keeps it out of git.
 */
export const importBackupIndexFile = '.stainlex/backup.index';
