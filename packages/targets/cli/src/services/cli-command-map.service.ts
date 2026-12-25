import { CliBodyInput, type ICliCommandMap } from '@stainlex/writer-kit';

import type { ICliCommandSource } from '../interfaces/i-cli-command-source.js';
import type { ICliFlag } from '../interfaces/i-cli-flag.js';
import type { ICliWriteContext } from '../interfaces/i-cli-write-context.js';
import type { CliResourceFileService } from './cli-resource-file.service.js';

/**
 * Lists every command of a CLI as its conformance driver reads it (M8 design appendix 1 §E, M10 task 816).
 * It is written beside the fixture, never into customer output (D177).
 */
export class CliCommandMapService {
  /**
   * @param cliResourceFileService - lists the commands and their flags, as the CLI has them.
   */
  constructor(private readonly cliResourceFileService: CliResourceFileService) {}

  /**
   * Builds the map.
   *
   * @param context - what the CLI is written from.
   * @returns one entry per command, in the CLI's order.
   */
  buildCommandMap(context: ICliWriteContext): ICliCommandMap {
    return {
      binaryName: context.identity.binaryName,
      commands: this.cliResourceFileService
        .listFileSources(context)
        .flatMap(({ sources }) => sources)
        .map(({ flags, leaf, resourcePath, typedCommand }) => ({
          target: [...resourcePath, leaf.method.name].join('.'),
          commandPath: typedCommand.split(' '),
          flags: flags
            .filter(({ constantValue }) => constantValue === null)
            .map((flag) => ({
              argument: this.toArgument(flag, leaf.method),
              flag: `--${flag.name}`,
            })),
          bodyInput: CliBodyInput.flags,
        })),
    };
  }

  /** The scenario argument a flag takes: a positional argument by its name, any other under `params`. */
  private toArgument(
    { location, wireName }: ICliFlag,
    { parameters }: ICliCommandSource['leaf']['method'],
  ): string {
    const isPositional = parameters.some(
      (parameter) =>
        parameter.isPositional &&
        parameter.wireName === wireName &&
        location.startsWith(parameter.location),
    );
    return isPositional ? wireName : `params.${wireName}`;
  }
}
