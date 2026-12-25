/**
 * The bytes a migrated candidate config was derived from, read back from git for `adopt`'s rung 2
 * (M19 design §4.6).
 */
export interface IPreMigrationConfig {
  /** The raw-byte MD5 of the pre-migration config, compared with G0's `config_hash`. */
  md5: string;
  /** Where the bytes came from, for the rung 2 line: `<old path> at <revision>`. */
  source: string;
}
