/**
 * The flags of `stainlex postman generate`, as commander parses them (F49, design §2.4).
 */
export interface IPostmanGenerateCommandOptions {
  /** `--out <dir>`: the directory the collection and its environment files are written to. */
  out: string;
  /** `--dry-run`: list the files, write none; `false` when not given. */
  dryRun: boolean;
}
