/**
 * The flag that lets an import move and delete files git cannot restore (M19 design §3.3).
 *
 * @remarks
 * The name is pending the maintainer (`--force`, Tailwind's, or `--allow-dirty`, cargo's: design
 * appendix 2 §15). Every message and the CLI option read it from here, so a rename is this one line.
 */
export const importForceFlag = '--force';

/**
 * Where `--force` copies every file the import moves, deletes or overwrites before it changes it,
 * as a POSIX path from the import's root (design §3.3). `.stainlex/.gitignore` keeps it out of git,
 * and discovery never searches it.
 */
export const importBackupDirectory = '.stainlex/backup';
