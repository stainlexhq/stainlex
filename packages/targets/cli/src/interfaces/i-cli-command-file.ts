import type { ICliCommandSource } from './i-cli-command-source.js';

/** One file of `pkg/cmd` and the commands in it, which its test file has too. */
export interface ICliCommandFile {
  /** The file's name, without `.go`. */
  fileStem: string;
  /** Its commands, in order. */
  sources: readonly ICliCommandSource[];
}
