/**
 * One option of a documented `stainlex` command, or one global flag, as commander registers it.
 */
export interface ICliOptionDoc {
  /** The flags as commander prints them, for example `-o, --out <dir>`. */
  flags: string;
  /** The short flag (`-o`), when there is one. */
  short?: string;
  /** The long flag (`--out`). */
  long: string;
  /** Where commander stores the value: the long flag in camel case, without `no-` for a negated flag (`excerpts`). */
  attributeName: string;
  /** Whether the flag turns a default-true value off, as `--no-excerpts` does. */
  negate: boolean;
  /** The value's placeholder (`dir`), when the option takes a value. */
  valueName?: string;
  /** The option's help text. */
  description: string;
  /** The value commander uses when the flag is absent, when there is one. */
  defaultValue?: string | number | boolean | readonly string[];
  /** Commander's own wording for the default, when the code gives one. */
  defaultDescription?: string;
  /** The values the option accepts, when the code restricts them. */
  choices?: readonly string[];
  /** Whether the command refuses to run without the option. */
  mandatory: boolean;
  /** Whether commander supplies the option itself (`-V, --version`, `-h, --help`). */
  builtIn: boolean;
}
