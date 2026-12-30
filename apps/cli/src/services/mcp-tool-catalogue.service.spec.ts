import { Command } from 'commander';
import { describe, expect, it, vi } from 'vitest';

import { cliCommandGroups } from '../constants/cli-command-groups.constant.js';
import { globalOptionEffects } from '../constants/global-option-effects.constant.js';
import { CommandEffect } from '../enums/command-effect.enum.js';
import { ExitCode } from '../enums/exit-code.enum.js';
import { McpAccess } from '../enums/mcp-access.enum.js';
import type { ICliCommandDoc } from '../interfaces/i-cli-command-doc.js';
import type { ICliOptions } from '../interfaces/i-cli-options.js';
import type { IMcpToolDefinition } from '../interfaces/i-mcp-tool-definition.js';
import type { IMcpToolInput } from '../interfaces/i-mcp-tool-input.js';
import {
  CapturingReporter,
  createCliProgramServiceOverUncalledCore,
} from './cli-program.spec-support.js';
import { McpToolCatalogueService } from './mcp-tool-catalogue.service.js';

/** What the real program read from one command line, with every action stubbed. */
interface IParsedCommandLine {
  /** The path of the command whose action ran. */
  path: string;
  /** The positional arguments, as the action receives them. */
  positionals: readonly unknown[];
  /** Every parsed option and global flag. */
  options: ICliOptions;
  /** The texts each value option was given, by long flag, before any parser. */
  rawValues: ReadonlyMap<string, readonly string[]>;
}

const defaultToolsets = ['get-started', 'build-and-release', 'migrate'];
const catalogue = new McpToolCatalogueService();
const program = createCliProgramServiceOverUncalledCore(new CapturingReporter());
const commands = await program.describeCommands();
const globalOptions = await program.describeGlobalOptions();

/** Option texts whose parser refuses anything else; every other option takes a text that starts with a dash. */
const validTexts: Readonly<Record<string, readonly string[]>> = {
  outputPath: ['typescript=-out', 'python=--out'],
};

/** Properties the CLI refuses beside another one of the same tool; their own tests cover them. */
const exclusiveProperties = ['settings'];

/** The tools an access level serves for a list of toolset slugs. */
function listTools(access: McpAccess, slugs: readonly string[]): readonly IMcpToolDefinition[] {
  const toolsets = catalogue.resolveToolsets(slugs, cliCommandGroups);
  return catalogue.listTools(commands, globalOptions, access, toolsets);
}

/** The tool of a name, failing the spec when it is not listed. */
function requireTool(access: McpAccess, name: string): IMcpToolDefinition {
  const tool = listTools(access, ['all']).find((candidate) => candidate.name === name);
  if (tool === undefined) {
    throw new Error(`${name} is not listed at ${access}`);
  }
  return tool;
}

/** The registered command at a path. */
function requireCommand(path: string): ICliCommandDoc {
  const command = commands.find((candidate) => candidate.path === path);
  if (command === undefined) {
    throw new Error(`${path} is not registered`);
  }
  return command;
}

/** The arguments of one call of a tool. */
function toArguments(tool: IMcpToolDefinition, input: IMcpToolInput): readonly string[] {
  return catalogue.toArguments(tool, requireCommand(tool.commandPath), globalOptions, input);
}

/** An input that sets every property of a tool to something other than its default. */
function createFullInput(tool: IMcpToolDefinition): IMcpToolInput {
  return Object.fromEntries(
    Object.entries(tool.inputSchema.properties)
      .filter(([name]) => !exclusiveProperties.includes(name))
      .map(([name, schema]): [string, IMcpToolInput[string]] => {
        if (schema.type === 'boolean') {
          return [name, schema.default !== true];
        }
        const texts = schema.enum ?? validTexts[name] ?? [`-${name}`, `--${name}`];
        return [name, schema.type === 'array' ? texts : texts[0]];
      }),
  );
}

/** A command's path without the program's name. */
function readCommandPath(command: Command): string {
  const { parent } = command;
  return parent === null ? '' : `${readCommandPath(parent)} ${command.name()}`.trim();
}

/** Parses a command line with the real program, stubbing every action, and returns what it read. */
async function parseCommandLine(args: readonly string[]): Promise<IParsedCommandLine> {
  const parsed: IParsedCommandLine[] = [];
  const rawValues = new Map<string, string[]>();
  const originalAction: unknown = Reflect.get(Command.prototype, 'action');
  const originalOn: unknown = Reflect.get(Command.prototype, 'on');
  if (typeof originalAction !== 'function' || typeof originalOn !== 'function') {
    throw new TypeError('commander no longer has Command.prototype.action and on');
  }
  const actionSpy = vi.spyOn(Command.prototype, 'action').mockImplementation(function stubAction(
    this: Command,
  ) {
    const recordCall = (...actionArguments: unknown[]): void => {
      parsed.push({
        path: readCommandPath(this),
        positionals: actionArguments.slice(0, -2),
        options: this.optsWithGlobals<ICliOptions>(),
        rawValues,
      });
    };
    Reflect.apply(originalAction, this, [recordCall]);
    return this;
  });
  // Commander listens to `option:<name>` for each option it registers, and the event carries the raw text.
  const onSpy = vi.spyOn(Command.prototype, 'on').mockImplementation(function recordRawValues(
    this: Command,
    event: string | symbol,
    listener: (...values: unknown[]) => void,
  ) {
    const recordAndListen = (...values: unknown[]): void => {
      const [value] = values;
      if (typeof event === 'string' && event.startsWith('option:') && typeof value === 'string') {
        const long = `--${event.slice('option:'.length)}`;
        rawValues.set(long, [...(rawValues.get(long) ?? []), value]);
      }
      listener(...values);
    };
    Reflect.apply(originalOn, this, [event, recordAndListen]);
    return this;
  });
  try {
    const reporter = new CapturingReporter();
    const exitCode = await createCliProgramServiceOverUncalledCore(reporter).run(
      ['node', 'stainlex', ...args],
      process.cwd(),
    );
    expect(reporter.stderr, args.join(' ')).toBe('');
    expect(exitCode, args.join(' ')).toBe(ExitCode.success);
  } finally {
    actionSpy.mockRestore();
    onSpy.mockRestore();
  }
  const [commandLine] = parsed;
  if (commandLine === undefined) {
    throw new Error(`no action ran for ${args.join(' ')}`);
  }
  return commandLine;
}

/** Checks every value of an input reached the parsed command line unchanged. */
function expectParsedInput(
  parsed: IParsedCommandLine,
  command: ICliCommandDoc,
  input: IMcpToolInput,
): void {
  const optionsByName = new Map(
    [...command.options, ...globalOptions]
      .filter((option) => option.valueName !== undefined)
      .map((option) => [option.attributeName, option] as const),
  );
  const argumentNames = command.arguments.map((argument) => argument.name);
  for (const [name, value] of Object.entries(input)) {
    const label = `${command.path} ${name}`;
    if (argumentNames.includes(name)) {
      expect(parsed.positionals[argumentNames.indexOf(name)], label).toEqual(value);
    } else if (typeof value === 'boolean') {
      expect(Reflect.get(parsed.options, name), label).toBe(value);
    } else {
      const long = optionsByName.get(name)?.long ?? '';
      expect(parsed.rawValues.get(long), label).toEqual([value].flat());
    }
  }
}

describe('McpToolCatalogueService', () => {
  it('round-trips every servable command through its derived schema', async () => {
    const tools = listTools(McpAccess.remote, ['all']);
    expect(tools.length).toBeGreaterThan(0);
    for (const tool of tools) {
      const input = createFullInput(tool);
      const parsed = await parseCommandLine(toArguments(tool, input));

      expect(parsed.path).toBe(tool.commandPath);
      expect(parsed.options.format).toBe('json');
      expectParsedInput(parsed, requireCommand(tool.commandPath), input);
    }
  });

  it('never offers integrate, push, resume or config-branch at any level', () => {
    for (const access of Object.values(McpAccess)) {
      const build = listTools(access, ['all']).find((tool) => tool.name === 'build');
      const names = Object.keys(build?.inputSchema.properties ?? {});

      expect(names, access).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^(integrate|push|resume|configBranch)$/u)]),
      );
      expect(build?.forcedArguments ?? []).not.toContain('--integrate');
    }
    expect(requireTool(McpAccess.remote, 'build').inputSchema.properties).toHaveProperty('offline');
  });

  it('never lets an agent name an environment variable, an address to send it to or a program to run', () => {
    const tools = listTools(McpAccess.remote, ['all']);
    const served = tools.flatMap((tool) => {
      const names = Object.keys(tool.inputSchema.properties);
      return requireCommand(tool.commandPath)
        .options.filter((option) => names.includes(option.attributeName))
        .map((option) => `${tool.name} ${option.flags}`);
    });

    expect(served.length).toBeGreaterThan(0);
    expect(
      served.filter((option) => /<NAME>|<url>|<executable>|header|proxy/u.test(option)),
    ).toEqual([]);
    expect(requireTool(McpAccess.remote, 'postman_push').inputSchema.properties).toHaveProperty(
      'collection',
    );
  });

  it('serves no command or option that pushes to a git remote, at any level (R31)', () => {
    const everyOption = commands.flatMap((command) =>
      command.options.map((option) => ({ command, option })),
    );
    const pushing = everyOption.filter(({ option }) =>
      /push|integrat|roll back/iu.test(`${option.long} ${option.description}`),
    );
    // Found by their own help text, so a new option that pushes is caught here before it is served.
    expect(pushing.map(({ command, option }) => `${command.path} ${option.long}`)).toEqual(
      expect.arrayContaining([
        'build --push',
        'build --integrate',
        'adopt --push',
        'adopt --rollback',
      ]),
    );

    for (const access of Object.values(McpAccess)) {
      const tools = listTools(access, ['all']);
      const served = pushing.filter(({ command, option }) => {
        const tool = tools.find((candidate) => candidate.commandPath === command.path);
        const isProperty = tool?.inputSchema.properties[option.attributeName] !== undefined;
        const isOwnBuildTarget = command.path === 'build' && option.long === '--target';
        return isProperty && !isOwnBuildTarget;
      });

      expect(
        served.map(({ command, option }) => `${command.path} ${option.long}`),
        access,
      ).toEqual([]);
      expect(
        tools.flatMap((tool) => tool.forcedArguments),
        access,
      ).not.toContain('--push');
    }
  });

  it('serves no command that runs a check file or a script, at any level (R47)', () => {
    for (const access of Object.values(McpAccess)) {
      const names = listTools(access, ['all']).map((tool) => tool.name);

      expect(names, access).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^monitor_(run|daemon|serve)$/u)]),
      );
    }
    expect(listTools(McpAccess.write, ['all']).map((tool) => tool.name)).toEqual(
      expect.arrayContaining([
        'monitor_init',
        'monitor_generate',
        'monitor_import_runscope',
        'monitor_bundle',
        'monitor_explain',
        'monitor_schema',
      ]),
    );
  });

  // Reviewed by hand. A tool or an input that is new here can reach the network: before adding it, check that an agent
  // cannot use it to send a secret, or anything it names, to an address it chooses.
  it('reaches the network only through these reviewed tools and inputs', () => {
    const offlineTools = new Map(
      listTools(McpAccess.write, ['all']).map((tool) => [tool.name, tool] as const),
    );
    const globalNames = globalOptions.map((option) => option.attributeName);
    const networkInputs = listTools(McpAccess.remote, ['all']).flatMap((tool) => {
      const offline = offlineTools.get(tool.name);
      const offlineInputs = Object.keys(offline?.inputSchema.properties ?? {});
      const inputs = Object.keys(tool.inputSchema.properties).filter(
        (name) => !offlineInputs.includes(name) && !globalNames.includes(name),
      );
      return offline !== undefined && inputs.length === 0 ? [] : [[tool.name, inputs] as const];
    });

    expect(Object.fromEntries(networkInputs)).toEqual({
      build: ['offline'],
      diff: ['offline'],
      conformance: ['offline'],
      preview: ['base', 'skipUnsupported'],
      adopt: ['repo', 'frozenAt', 'configRepo', 'transformedSpec', 'botIdentity', 'resume'],
      monitor_setup: ['platform'],
      monitor_import_runscope: ['bucket'],
      monitor_dashboard: ['history', 'out', 'excerpts'],
      postman_setup: [],
      postman_push: ['out', 'collection', 'prune', 'dryRun', 'create', 'workspace'],
    });
    expect(globalOptionEffects.filter(({ effect }) => effect === CommandEffect.remote)).toEqual([
      { long: '--allow-remote-refs', effect: CommandEffect.remote, omittedEffect: null },
    ]);
  });

  it('forces --offline on build and diff below remote', async () => {
    const lines = [
      { access: McpAccess.write, name: 'build', input: {} },
      { access: McpAccess.read, name: 'diff', input: { base: 'HEAD' } },
      { access: McpAccess.write, name: 'diff', input: { base: 'HEAD' } },
    ];
    for (const { access, name, input } of lines) {
      const tool = requireTool(access, name);
      const parsed = await parseCommandLine(toArguments(tool, input));

      expect(tool.forcedArguments).toEqual(['--offline']);
      expect(tool.inputSchema.properties).not.toHaveProperty('offline');
      expect(parsed.options).toMatchObject({ offline: true });
    }
    expect(requireTool(McpAccess.remote, 'build').forcedArguments).toEqual([]);
    expect(requireTool(McpAccess.remote, 'diff').forcedArguments).toEqual([]);
  });

  it('lists only read tools and read options at --allow read', () => {
    const tools = listTools(McpAccess.read, ['all']);
    const effects = new Map(
      cliCommandGroups
        .flatMap((group) => group.commands)
        .map((entry) => [entry.path, entry.effect] as const),
    );

    for (const tool of tools) {
      expect(effects.get(tool.commandPath), tool.name).toBe(CommandEffect.read);
      expect(tool.annotations, tool.name).toEqual({
        readOnlyHint: true,
        destructiveHint: false,
        openWorldHint: false,
      });
      expect(tool.inputSchema.properties, tool.name).not.toHaveProperty('allowRemoteRefs');
    }
    expect(Object.keys(requireTool(McpAccess.read, 'lint').inputSchema.properties)).toEqual([
      'spec',
      'config',
      'failOn',
      'verbose',
    ]);
    const migrateProperties = requireTool(McpAccess.read, 'migrate').inputSchema.properties;
    expect(migrateProperties).not.toHaveProperty('write');
    expect(migrateProperties).not.toHaveProperty('out');
  });

  it('lists 8 tools at the defaults and 25 at remote with all toolsets', () => {
    expect(listTools(McpAccess.read, defaultToolsets).map((tool) => tool.name)).toEqual([
      'lint',
      'schema',
      'spec',
      'explain',
      'diff',
      'migrate',
      'release_status',
      'workspace_status',
    ]);
    expect(listTools(McpAccess.remote, ['all'])).toHaveLength(25);
  });

  it.each([
    [McpAccess.read, 8, 10],
    [McpAccess.write, 11, 19],
    [McpAccess.remote, 13, 25],
  ])('at %s, lists %i tools at the defaults and %i with all toolsets', (access, some, every) => {
    expect([listTools(access, defaultToolsets).length, listTools(access, ['all']).length]).toEqual([
      some,
      every,
    ]);
  });

  it('leaves out a command whose required option is above the access level', () => {
    const names = listTools(McpAccess.write, ['all']).map((tool) => tool.name);

    expect(names).not.toContain('monitor_dashboard');
    expect(names).toContain('monitor_generate');
  });

  it('passes a value starting with a dash as a value', async () => {
    const diff = requireTool(McpAccess.read, 'diff');
    const args = toArguments(diff, { base: '--breaking', sdkRepo: '--offline' });
    const parsed = await parseCommandLine(args);

    expect(args).toEqual([
      'diff',
      '--sdk-repo=--offline',
      '--offline',
      '--format=json',
      '--',
      '--breaking',
    ]);
    expect(parsed.positionals[0]).toBe('--breaking');
    expect(parsed.options).toMatchObject({ breaking: false, sdkRepo: '--offline' });
  });

  it('derives skipUnsupported and target on build', () => {
    const { properties } = requireTool(McpAccess.write, 'build').inputSchema;

    expect(properties.skipUnsupported).toMatchObject({ type: 'boolean', default: false });
    expect(properties.target).toMatchObject({ type: 'array', items: { type: 'string' } });
  });

  it('serves --no-report-file beside --report-file as its own property', async () => {
    // Only `monitor run` has such a pair, and it is not served (R47), so its group is served here.
    const servedGroups = cliCommandGroups.map((group) => ({
      ...group,
      commands: group.commands.map((entry) =>
        entry.path === 'monitor run' ? { ...entry, effect: CommandEffect.remote } : entry,
      ),
    }));
    const [run] = catalogue.listTools(
      [requireCommand('monitor run')],
      globalOptions,
      McpAccess.remote,
      servedGroups,
    );
    const parsed = await parseCommandLine(
      run === undefined ? [] : toArguments(run, { noReportFile: true }),
    );

    expect(run?.inputSchema.properties.reportFile).toMatchObject({ type: 'string' });
    expect(parsed.options).toMatchObject({ reportFile: false });
  });

  it('serves --settings of monitor schema, which --report excludes', async () => {
    const schema = requireTool(McpAccess.read, 'monitor_schema');
    const parsed = await parseCommandLine(toArguments(schema, { settings: true }));

    expect(parsed.options).toMatchObject({ settings: true, report: false });
  });

  it('fails on an argument named like an option', () => {
    const lint = requireCommand('lint');
    const clashing: ICliCommandDoc = {
      ...lint,
      arguments: [{ name: 'config', description: 'x', required: false, variadic: false }],
    };

    expect(() =>
      catalogue.listTools([clashing], globalOptions, McpAccess.read, cliCommandGroups),
    ).toThrow('two of its arguments and options are both named config');
  });

  it('fails on an argument named like an option the access level hides', () => {
    const build = requireCommand('build');
    const clashing: ICliCommandDoc = {
      ...build,
      arguments: [{ name: 'push', description: 'x', required: false, variadic: false }],
    };

    expect(() =>
      catalogue.listTools([clashing], globalOptions, McpAccess.write, cliCommandGroups),
    ).toThrow('two of its arguments and options are both named push');
  });

  it('serves neither an unclassified option nor an unclassified command', () => {
    const lint = requireCommand('lint');
    const unclassified = [
      {
        ...lint,
        options: lint.options.flatMap((option) =>
          option.long === '--fix'
            ? [option, { ...option, long: '--new', attributeName: 'new' }]
            : [option],
        ),
      },
      { ...lint, path: 'brand-new' },
    ];
    const tools = catalogue.listTools(
      unclassified,
      globalOptions,
      McpAccess.remote,
      cliCommandGroups,
    );

    expect(tools.map((tool) => tool.name)).toEqual(['lint']);
    expect(tools[0]?.inputSchema.properties).not.toHaveProperty('new');
  });

  it('refuses an unknown toolset naming the valid slugs', () => {
    expect(() => catalogue.resolveToolsets(['migrate', 'bogus'], cliCommandGroups)).toThrow(
      '--toolsets bogus is not a toolset; use all or any of get-started, build-and-release, migrate, test, monitor, postman.',
    );
  });
});
