import { defaultMcpToolsets } from '../constants/default-mcp-toolsets.constant.js';
import { globalOptionEffects } from '../constants/global-option-effects.constant.js';
import { CommandEffect } from '../enums/command-effect.enum.js';
import { McpAccess } from '../enums/mcp-access.enum.js';
import { McpToolsetUnknownException } from '../exceptions/mcp-toolset-unknown.exception.js';
import type { ICliArgumentDoc } from '../interfaces/i-cli-argument-doc.js';
import type { ICliCommandDoc } from '../interfaces/i-cli-command-doc.js';
import type { ICliCommandEntry } from '../interfaces/i-cli-command-entry.js';
import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';
import type { ICliOptionDoc } from '../interfaces/i-cli-option-doc.js';
import type { ICliOptionEffect } from '../interfaces/i-cli-option-effect.js';
import type { IMcpCommandAccess } from '../interfaces/i-mcp-command-access.js';
import type { IMcpServedOptions } from '../interfaces/i-mcp-served-options.js';
import type { IMcpToolDefinition } from '../interfaces/i-mcp-tool-definition.js';
import type { IMcpToolInputSchema } from '../interfaces/i-mcp-tool-input-schema.js';
import type { IMcpToolInput } from '../interfaces/i-mcp-tool-input.js';
import type { IMcpToolPropertySchema } from '../interfaces/i-mcp-tool-property-schema.js';

/** The effects from the least to the most reach: an effect's place here is its rank. */
const effectOrder: readonly CommandEffect[] = Object.values(CommandEffect);

/** The slug that enables every toolset. */
const everyToolsetSlug = 'all';

/** What a tool's description says about its reach, by the highest effect it exposes. */
const effectSentences: Readonly<Record<CommandEffect, string>> = {
  [CommandEffect.read]:
    'Read-only: it changes nothing but caches and temporary directories, and makes no network calls.',
  [CommandEffect.write]: 'It can write files on this machine, and makes no network calls.',
  [CommandEffect.remote]: 'It can write files on this machine and make network calls.',
  [CommandEffect.unservable]: '',
};

/**
 * Derives the tools of `stainlex mcp` from the CLI's own command registry, and a tool call's arguments from its input
 * (M11 design v2 §3, §4, D210–D212).
 *
 * @remarks
 * - No tool is hand-written: a command added to the CLI becomes a tool once its effects are classified.
 * - Fails closed: an unclassified option is unservable, and an unclassified command is absent.
 * - A command whose required option is above the access level is absent too: no call of it could succeed.
 */
export class McpToolCatalogueService {
  /**
   * The command groups a list of toolset slugs enables. A group with no servable command (`mcp`'s own) is no toolset.
   *
   * @param slugs - group names in kebab case (`build-and-release`), or `all`.
   * @param groups - every command group, with its effects.
   * @returns the enabled groups, in group order.
   * @throws McpToolsetUnknownException when a slug names no group, listing the valid ones.
   */
  resolveToolsets(
    slugs: readonly string[],
    groups: readonly ICliCommandGroup[],
  ): readonly ICliCommandGroup[] {
    const servableGroups = groups.filter((group) =>
      group.commands.some(({ effect }) => effect !== null && effect !== CommandEffect.unservable),
    );
    const validSlugs = servableGroups.map((group) => this.toToolsetSlug(group));
    const unknownSlug = slugs.find(
      (slug) => slug !== everyToolsetSlug && !validSlugs.includes(slug),
    );
    if (unknownSlug !== undefined) {
      throw new McpToolsetUnknownException(unknownSlug, validSlugs);
    }
    return slugs.includes(everyToolsetSlug)
      ? servableGroups
      : servableGroups.filter((group) => slugs.includes(this.toToolsetSlug(group)));
  }

  /**
   * A command group's toolset slug, for example `build-and-release`.
   */
  toToolsetSlug(group: ICliCommandGroup): string {
    return group.name.toLowerCase().replaceAll(' ', '-');
  }

  /**
   * The tools the access level and toolsets serve, in registry order.
   *
   * @param commands - every registered command, from `CliCommandDocService.describeCommands`.
   * @param globalOptions - the program's global flags, from `CliCommandDocService.describeGlobalOptions`.
   * @param access - the `--allow` level.
   * @param toolsets - the enabled groups with their effects, from {@link resolveToolsets}.
   * @throws Error, an internal fault, when a command's argument and option would share a property name.
   */
  listTools(
    commands: readonly ICliCommandDoc[],
    globalOptions: readonly ICliOptionDoc[],
    access: McpAccess,
    toolsets: readonly ICliCommandGroup[],
  ): readonly IMcpToolDefinition[] {
    const entries = new Map(
      toolsets.flatMap((group) => group.commands).map((entry) => [entry.path, entry] as const),
    );
    const accessEffect = CommandEffect[access];
    const servedGlobals = this.serveOptions(globalOptions, globalOptionEffects, accessEffect);
    return commands.flatMap((command) => {
      const entry = entries.get(command.path);
      if (entry === undefined) {
        return [];
      }
      this.assertDistinctNames(command, globalOptions);
      return this.toServedTools(command, entry, servedGlobals, accessEffect);
    });
  }

  /**
   * How each command is served, for the generated docs: its toolset, the lowest level that lists it, and what is
   * forced on it there.
   *
   * @param commands - every registered command.
   * @param globalOptions - the program's global flags.
   * @param groups - every command group, with its effects.
   * @returns one record per grouped command, in registry order.
   */
  describeAccess(
    commands: readonly ICliCommandDoc[],
    globalOptions: readonly ICliOptionDoc[],
    groups: readonly ICliCommandGroup[],
  ): readonly IMcpCommandAccess[] {
    const toolsByLevel = Object.values(McpAccess).map((access) => ({
      access,
      tools: this.listTools(commands, globalOptions, access, groups),
    }));
    return commands.flatMap(({ path }) => {
      const group = groups.find(({ commands: entries }) =>
        entries.some((entry) => entry.path === path),
      );
      if (group === undefined) {
        return [];
      }
      const toolset = this.toToolsetSlug(group);
      const [lowest] = toolsByLevel.flatMap(({ access, tools }) =>
        tools.filter((tool) => tool.commandPath === path).map((tool) => ({ access, tool })),
      );
      return [
        {
          path,
          toolset,
          isDefaultToolset: defaultMcpToolsets.includes(toolset),
          unservedReason: this.describeUnserved(
            group.commands.find((entry) => entry.path === path),
          ),
          toolName: lowest?.tool.name ?? null,
          access: lowest?.access ?? null,
          forcedArguments: lowest?.tool.forcedArguments ?? [],
        },
      ];
    });
  }

  /**
   * Why no flags serve a command, or `null` when some do.
   */
  private describeUnserved(entry: ICliCommandEntry | undefined): string | null {
    return entry?.effect === null
      ? 'it only groups its subcommands'
      : (entry?.unservedReason ?? null);
  }

  /**
   * The arguments after `stainlex` that run a tool call: the path, the command's options, the forced flags, the global
   * flags, `--format=json`, then `--` and the positional arguments.
   *
   * @param tool - the tool called.
   * @param command - the command it runs.
   * @param globalOptions - the program's global flags.
   * @param input - the call's input, already validated against the tool's schema.
   * @remarks
   * No shell reads them. A value is joined to its flag with `=` and a positional follows `--`, so a value that starts
   * with a dash stays a value.
   */
  toArguments(
    tool: IMcpToolDefinition,
    command: ICliCommandDoc,
    globalOptions: readonly ICliOptionDoc[],
    input: IMcpToolInput,
  ): readonly string[] {
    const toFlags = (options: readonly ICliOptionDoc[]): string[] =>
      options
        .filter((option) => Object.hasOwn(tool.inputSchema.properties, option.attributeName))
        .flatMap((option) => this.toOptionArguments(option, input[option.attributeName]));
    const positionals = command.arguments.flatMap((argument) =>
      this.toValues(input[argument.name]),
    );
    return [
      ...command.path.split(' '),
      ...toFlags(this.namePairedNegations(command.options)),
      ...tool.forcedArguments,
      ...toFlags(globalOptions),
      '--format=json',
      ...(positionals.length === 0 ? [] : ['--', ...positionals]),
    ];
  }

  /**
   * The command's one tool, or none when it is a group or reaches above the access level.
   */
  private toServedTools(
    command: ICliCommandDoc,
    entry: ICliCommandEntry,
    servedGlobals: IMcpServedOptions,
    accessEffect: CommandEffect,
  ): IMcpToolDefinition[] {
    if (entry.effect === null) {
      return [];
    }
    const servedOptions = this.serveOptions(
      this.namePairedNegations(command.options),
      entry.optionEffects,
      accessEffect,
    );
    const effectiveEffect = this.findHighestEffect([
      entry.effect,
      ...servedOptions.unavoidableEffects,
    ]);
    if (!this.isWithin(effectiveEffect, accessEffect)) {
      return [];
    }
    const highestEffect = this.findHighestEffect([
      effectiveEffect,
      ...servedOptions.exposedEffects,
      ...servedGlobals.exposedEffects,
    ]);
    return [
      {
        name: command.path.replaceAll(' ', '_'),
        title: `stainlex ${command.path}`,
        description: `${command.description}\n\nRuns stainlex ${command.path}. ${effectSentences[highestEffect]}`,
        inputSchema: this.toInputSchema(command, [
          ...servedOptions.exposed,
          ...servedGlobals.exposed,
        ]),
        annotations: {
          readOnlyHint: highestEffect === CommandEffect.read,
          destructiveHint: highestEffect !== CommandEffect.read,
          openWorldHint: highestEffect === CommandEffect.remote,
        },
        commandPath: command.path,
        forcedArguments: servedOptions.forced,
      },
    ];
  }

  /**
   * Gives a negated flag its own name when the option it negates is registered too: commander stores
   * `--report-file <file>` and `--no-report-file` under one attribute, but a tool needs two properties, `reportFile`
   * and `noReportFile`.
   */
  private namePairedNegations(options: readonly ICliOptionDoc[]): readonly ICliOptionDoc[] {
    return options.map((option) => {
      const { attributeName } = option;
      const isPaired =
        option.negate &&
        options.some((other) => !other.negate && other.attributeName === attributeName);
      return isPaired
        ? {
            ...option,
            attributeName: `no${attributeName.charAt(0).toUpperCase()}${attributeName.slice(1)}`,
            negate: false,
          }
        : option;
    });
  }

  /**
   * Splits options by what the access level allows; an option with no classification is unservable.
   */
  private serveOptions(
    options: readonly ICliOptionDoc[],
    optionEffects: readonly ICliOptionEffect[],
    accessEffect: CommandEffect,
  ): IMcpServedOptions {
    const classified = options.map((option) => {
      const { effect, omittedEffect } = optionEffects.find(
        (optionEffect) => optionEffect.long === option.long,
      ) ?? { effect: CommandEffect.unservable, omittedEffect: null };
      const isAllowed = this.isWithin(effect, accessEffect);
      const isOmissionAllowed =
        omittedEffect === null || this.isWithin(omittedEffect, accessEffect);
      return { option, effect, omittedEffect, isAllowed, isOmissionAllowed };
    });
    const exposed = classified.filter((row) => row.isAllowed && row.isOmissionAllowed);
    const hidden = classified.filter((row) => !row.isAllowed);
    return {
      exposed: exposed.map((row) => row.option),
      exposedEffects: exposed.map((row) => row.effect),
      forced: classified
        .filter((row) => row.isAllowed && !row.isOmissionAllowed)
        .map((row) => row.option.long),
      unavoidableEffects: hidden.flatMap((row) => [
        ...(row.omittedEffect === null ? [] : [row.omittedEffect]),
        ...(row.option.mandatory ? [row.effect] : []),
      ]),
    };
  }

  /**
   * Refuses a command two of whose arguments, options and global flags share a property name. Options the access level
   * hides count too: a call's input names a property, so an argument named like a hidden option would set it.
   *
   * @throws Error, an internal fault, naming the shared name.
   */
  private assertDistinctNames(
    command: ICliCommandDoc,
    globalOptions: readonly ICliOptionDoc[],
  ): void {
    const names = [
      ...command.arguments.map((argument) => argument.name),
      ...this.namePairedNegations(command.options).map((option) => option.attributeName),
      ...globalOptions.map((option) => option.attributeName),
    ];
    const sharedName = names.find((name, index) => names.indexOf(name) !== index);
    if (sharedName !== undefined) {
      throw new Error(
        `stainlex ${command.path}: two of its arguments and options are both named ${sharedName}, so its tool cannot tell them apart.`,
      );
    }
  }

  /**
   * The closed input schema: positional arguments first, then the served options and global flags.
   */
  private toInputSchema(
    command: ICliCommandDoc,
    options: readonly ICliOptionDoc[],
  ): IMcpToolInputSchema {
    return {
      type: 'object',
      properties: Object.fromEntries([
        ...command.arguments.map(
          (argument) => [argument.name, this.toArgumentSchema(argument)] as const,
        ),
        ...options.map((option) => [option.attributeName, this.toOptionSchema(option)] as const),
      ]),
      required: [
        ...command.arguments
          .filter((argument) => argument.required)
          .map((argument) => argument.name),
        ...options.filter((option) => option.mandatory).map((option) => option.attributeName),
      ],
      additionalProperties: false,
    };
  }

  /**
   * A positional argument's property.
   */
  private toArgumentSchema(argument: ICliArgumentDoc): IMcpToolPropertySchema {
    const { description } = argument;
    return argument.variadic
      ? { type: 'array', description, items: { type: 'string' } }
      : { type: 'string', description };
  }

  /**
   * An option's property: a boolean for a flag, a string for a value, a list for a repeatable option.
   */
  private toOptionSchema(option: ICliOptionDoc): IMcpToolPropertySchema {
    const { description } = option;
    if (option.valueName === undefined) {
      return { type: 'boolean', description, default: option.negate };
    }
    const valueSchema: Pick<IMcpToolPropertySchema, 'type' | 'enum'> = {
      type: 'string',
      ...(option.choices === undefined ? {} : { enum: [...option.choices] }),
    };
    return Array.isArray(option.defaultValue)
      ? { type: 'array', description, items: valueSchema }
      : { ...valueSchema, description };
  }

  /**
   * An option's arguments for one input value; none when it was left out or restates the flag's default.
   */
  private toOptionArguments(option: ICliOptionDoc, value: IMcpToolInput[string]): string[] {
    if (typeof value === 'boolean') {
      return value === option.negate ? [] : [option.long];
    }
    return this.toValues(value).map((text) => `${option.long}=${text}`);
  }

  /**
   * An input value as the list of texts it stands for.
   */
  private toValues(value: IMcpToolInput[string]): readonly string[] {
    if (value === undefined || typeof value === 'boolean') {
      return [];
    }
    return typeof value === 'string' ? [value] : value;
  }

  /**
   * Whether an effect ranks at or below the access level's.
   */
  private isWithin(effect: CommandEffect, accessEffect: CommandEffect): boolean {
    return effectOrder.indexOf(effect) <= effectOrder.indexOf(accessEffect);
  }

  /**
   * The effect with the most reach.
   */
  private findHighestEffect(effects: readonly CommandEffect[]): CommandEffect {
    return effects.reduce((highest, effect) => (this.isWithin(effect, highest) ? highest : effect));
  }
}
