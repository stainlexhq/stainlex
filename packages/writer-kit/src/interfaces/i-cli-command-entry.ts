import type { CliBodyInput } from '../enums/cli-body-input.enum.js';
import type { ICliFlagEntry } from './i-cli-flag-entry.js';

/** The CLI command one SDK method is run through (M8 design appendix 1 §E, M10 817). */
export interface ICliCommandEntry {
  /** The neutral method name, `IConformanceMethodName.neutral`, such as `cards.transactions.list`. */
  target: string;
  /** The words after the binary name that select the command. */
  commandPath: string[];
  /** The flags, in the order the driver passes them. */
  flags: ICliFlagEntry[];
  /** How the request body reaches the command. */
  bodyInput: CliBodyInput;
  /**
   * The body field that would choose a streamed answer, such as `stream`: a command that always streams
   * has no flag for it (ruling R46). `null` for any other command.
   */
  streamArgument: string | null;
}
