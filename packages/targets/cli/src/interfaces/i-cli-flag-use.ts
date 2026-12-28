/** One use of a flag on a command line, before it is written as Go or as shell words. */
export interface ICliFlagUse {
  /** The flag with its dashes, and the value of a plain boolean: `--tags`, `--gift=true`. */
  flag: string;
  /** The text of its value, or `null` for a plain boolean and for a file. */
  value: string | null;
  /** Whether its value is the path of a file. */
  isFile: boolean;
}
