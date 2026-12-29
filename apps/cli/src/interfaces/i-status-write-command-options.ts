/** The flags of every `status` command that changes the page, as commander parses them (F50, design appendix §C). */
export interface IStatusWriteCommandOptions {
  /** `--without-admin`: write to the public store directly. */
  withoutAdmin?: boolean;
  /** `--store`: the public store, in place of `publishTo` of `status.yml`. */
  store?: string;
  /** `--dry-run`: only show what readers would see. */
  dryRun?: boolean;
  /** `--drill`: rehearse writing without the admin. */
  drill?: boolean;
  /** `--tell`: whom to email, which needs the admin. */
  tell?: string;
}
