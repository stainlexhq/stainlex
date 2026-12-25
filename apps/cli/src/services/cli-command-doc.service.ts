import { type Argument, type Command, type Option } from 'commander';

import { laterPhaseCommands } from '../constants/later-phase-commands.constant.js';
import type { ICliArgumentDoc } from '../interfaces/i-cli-argument-doc.js';
import type { ICliCommandDoc } from '../interfaces/i-cli-command-doc.js';
import type { ICliOptionDoc } from '../interfaces/i-cli-option-doc.js';

/** The flags commander adds itself, which every command inherits. */
const builtInFlags: readonly string[] = ['--version', '--help'];
/** Matches the value placeholder in an option's flags: `<dir>` or `[dir]`. */
const valueNamePattern = /[<[]([^>\]]+)[>\]]/u;

/**
 * Reads a commander program into plain documentation records, the single source for the generated
 * CLI reference (F42).
 *
 * @remarks
 * - Hidden options (the `monitor init --ci` alias) and the later-phase stubs (`studio`, `lsp`) are
 *   left out, as `--help` leaves them out or answers "lands in phase N".
 * - Everything is in registration order, so the output is deterministic.
 */
export class CliCommandDocService {
  /**
   * Every command under the program, parents before their subcommands.
   *
   * @param program - the program with every command registered.
   * @returns one record per documented command; the program itself is not one of them.
   */
  describeCommands(program: Command): readonly ICliCommandDoc[] {
    const laterPhaseNames = laterPhaseCommands.map((laterPhase) => laterPhase.name);
    return program.commands
      .filter((command) => !laterPhaseNames.includes(command.name()))
      .flatMap((command) => this.describeTree(command, [command.name()]));
  }

  /**
   * The program's global flags, with commander's `-V, --version` and `-h, --help` marked built-in.
   *
   * @param program - the program with its global flags.
   */
  describeGlobalOptions(program: Command): readonly ICliOptionDoc[] {
    return program
      .createHelp()
      .visibleOptions(program)
      .map((option) => this.describeOption(option));
  }

  /**
   * A command's record followed by those of its subcommands, depth first.
   */
  private describeTree(command: Command, path: readonly string[]): ICliCommandDoc[] {
    return [
      this.describeCommand(command, path),
      ...command.commands.flatMap((subcommand) =>
        this.describeTree(subcommand, [...path, subcommand.name()]),
      ),
    ];
  }

  /**
   * One command's record.
   */
  private describeCommand(command: Command, path: readonly string[]): ICliCommandDoc {
    return {
      path: path.join(' '),
      summary: command.summary(),
      description: command.description(),
      arguments: command.registeredArguments.map((argument) => this.describeArgument(argument)),
      options: command.options
        .filter((option) => !option.hidden)
        .map((option) => this.describeOption(option)),
      subcommands: command.commands.map((subcommand) => [...path, subcommand.name()].join(' ')),
    };
  }

  /**
   * One positional argument's record.
   */
  private describeArgument(argument: Argument): ICliArgumentDoc {
    return {
      name: argument.name(),
      description: argument.description,
      required: argument.required,
      variadic: argument.variadic,
    };
  }

  /**
   * One option's record.
   */
  private describeOption(option: Option): ICliOptionDoc {
    const long = option.long ?? option.flags;
    return {
      flags: option.flags,
      ...(option.short === undefined ? {} : { short: option.short }),
      long,
      attributeName: option.attributeName(),
      negate: option.negate,
      ...this.describeValue(option),
      description: option.description,
      mandatory: option.mandatory,
      builtIn: builtInFlags.includes(long),
    };
  }

  /**
   * The value-related fields of an option: its placeholder, default, default wording and choices,
   * each present only when the code sets it.
   */
  private describeValue(option: Option): Partial<ICliOptionDoc> {
    const valueName = valueNamePattern.exec(option.flags)?.[1];
    // Commander types a default as `any`, which lint refuses to assign uncast. A `.default(null)`
    // option has none to print.
    const defaultValue = option.defaultValue as ICliOptionDoc['defaultValue'] | null;
    return {
      ...(valueName === undefined ? {} : { valueName }),
      ...(defaultValue === undefined || defaultValue === null ? {} : { defaultValue }),
      ...(option.defaultValueDescription === undefined
        ? {}
        : { defaultDescription: option.defaultValueDescription }),
      ...(option.argChoices === undefined ? {} : { choices: option.argChoices }),
    };
  }
}
