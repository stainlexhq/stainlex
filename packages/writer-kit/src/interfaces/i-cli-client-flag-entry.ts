/** One client option and the global flag the CLI takes it as (M10 task 817). */
export interface ICliClientFlagEntry {
  /** The option by its config spelling, such as `api_key`, or `environment`. */
  option: string;
  /** The flag it is passed as, such as `--api-key`. */
  flag: string;
}
