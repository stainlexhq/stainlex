/**
 * The name of stainlex's own folder beside the config (M19 design §2.3a).
 */
export const stainlexFolderName = '.stainlex';

/**
 * The `.gitignore` the import writes into `.stainlex/` when the folder has none (design §2.3a): runtime
 * state and `--force`'s backups stay out of git, and the workspace file is never ignored.
 */
export const stainlexFolderGitignore = '*\n!.gitignore\n!workspace.json\n';
