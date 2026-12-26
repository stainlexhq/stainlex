import {
  CliBodyInput,
  type ICliCommandEntry,
  type ICliCommandMap,
  type ICliFlagEntry,
} from '@stainlex/writer-kit';

import {
  environmentFlagName,
  listClientFlags,
  listSelectableEnvironments,
} from '../constants/cli-client-flag.constant.js';
import { CliFlagLocation } from '../enums/cli-flag-location.enum.js';
import { CliHandlerKind } from '../enums/cli-handler-kind.enum.js';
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
    const { identity, model } = context;
    return {
      binaryName: identity.binaryName,
      clientFlags: [
        ...listClientFlags(model).map(({ flagName, option }) => ({
          option: option.name,
          flag: `--${flagName}`,
        })),
        ...(listSelectableEnvironments(model).length > 0
          ? [{ option: environmentFlagName, flag: `--${environmentFlagName}` }]
          : []),
      ],
      commands: this.cliResourceFileService
        .listFileSources(context)
        .flatMap(({ sources }) => sources)
        .map((source) => this.toCommandEntry(source)),
    };
  }

  /** One command. A body that is not a file is piped, as YAML or JSON. */
  private toCommandEntry({
    flags,
    leaf,
    resourcePath,
    typedCommand,
  }: ICliCommandSource): ICliCommandEntry {
    const { handlerKind, method } = leaf;
    const flagEntries = flags
      .filter(({ constantValue }) => constantValue === null)
      .map((flag) => this.toFlagEntry(flag, method));
    const isPiped = flagEntries.some(({ isFile, isInBody }) => isInBody && !isFile);
    return {
      target: [...resourcePath, method.name].join('.'),
      commandPath: typedCommand.split(' '),
      flags: flagEntries,
      bodyInput: isPiped ? CliBodyInput.stdin : CliBodyInput.flags,
      streamArgument:
        handlerKind === CliHandlerKind.streaming
          ? (method.streaming?.paramDiscriminator ?? null)
          : null,
    };
  }

  /** One request flag. */
  private toFlagEntry(
    { isFileInput, location, name, wireName }: ICliFlag,
    { bodyParameterName }: ICliCommandSource['leaf']['method'],
  ): ICliFlagEntry {
    const isWholeBody = location === CliFlagLocation.bodyRoot;
    return {
      argument: isWholeBody ? (bodyParameterName ?? wireName) : wireName,
      flag: `--${name}`,
      isInBody: isWholeBody || location === CliFlagLocation.body,
      isWholeBody,
      isFile: isFileInput,
    };
  }
}
