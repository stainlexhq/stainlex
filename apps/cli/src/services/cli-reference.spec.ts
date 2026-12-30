import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  generatedEnd,
  generatedStart,
  planPages,
  renderCommandBlock,
  replaceGeneratedBlock,
  toPageFileName,
} from '../../tools/cli-reference-render.mjs';
import { DiagnosticCollector, diagnosticCatalogue } from '@stainlex/diagnostics';
import { cliCommandGroups } from '../constants/cli-command-groups.constant.js';
import { globalOptionEffects } from '../constants/global-option-effects.constant.js';
import { CommandEffect } from '../enums/command-effect.enum.js';
import type { ICliCommandDoc } from '../interfaces/i-cli-command-doc.js';
import type { ICliCommandEntry } from '../interfaces/i-cli-command-entry.js';
import type { ICliCommandGroup } from '../interfaces/i-cli-command-group.js';
import { stainlexVersion } from '../../../../packages/core/src/constants/stainlex-version.constant.js';
import {
  ExtraFilesUpdaterService,
  ReleaseJsonService,
} from '../../../../packages/release/src/index.js';
import { YamlSourceService } from '../../../../packages/source-positions/src/index.js';
import type { ICliMcpDocs } from '../interfaces/i-cli-mcp-docs.js';
import {
  CapturingReporter,
  createCliProgramServiceOverUncalledCore,
} from './cli-program.spec-support.js';
import { McpToolCatalogueService } from './mcp-tool-catalogue.service.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const cliDocsDirectory = join(repositoryRoot, 'docs', 'cli');
const program = createCliProgramServiceOverUncalledCore(new CapturingReporter());
const commands = await program.describeCommands();
const globalOptions = await program.describeGlobalOptions();
const mcpDocs: ICliMcpDocs = {
  version: stainlexVersion,
  accesses: new McpToolCatalogueService().describeAccess(commands, globalOptions, cliCommandGroups),
};
const mcpPagePath = 'docs/cli/commands/mcp.md';
const commandsByPath = new Map(commands.map((command) => [command.path, command]));
const globalFlagNames = new Set(globalOptions.map((option) => option.long));
const flagPattern = /(?<![\w-])--[a-z][\w-]*/gu;
const commandMentionPattern = /(?:^|`)(?:\$ )?stainlex ((?:[a-z][\w-]* ?)+)/gmu;
/** A stainlex invocation, bare or through npx (`npx --yes @stainlex/cli@0.1.3 monitor run`): the words are its command. */
const invocationPattern = /(?:stainlex|@stainlex\/cli(?:@[\w.<>-]+)?)((?: [a-z][\w-]*)+)/u;

/**
 * The other programs a deploy guide runs (`gcloud scheduler jobs create http --uri=...`, `wrangler d1 execute
 * --remote`). Their flags are theirs, so a code span or fenced line that starts with one is not checked, nor are the
 * lines a trailing `\` continues it onto.
 */
const otherProgramNames = new Set([
  'aws',
  'cd',
  'curl',
  'docker',
  'export',
  'gcloud',
  'gh',
  'git',
  'npm',
  'npx',
  'sam',
  'wrangler',
]);

/**
 * The fence languages that list a file's content (a generated workflow, template or deploy script). The generator
 * owns that text, and its own tests check it, so its lines are not checked here.
 */
const fileListingLanguages = new Set(['bash', 'dockerfile', 'json', 'sql', 'toml', 'yaml']);

/**
 * Every markdown page under `docs/cli`, as a path relative to it.
 */
function listCliPages(): string[] {
  return readdirSync(cliDocsDirectory, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.md'))
    .map((path) => path.split(sep).join('/'))
    .sort();
}

/**
 * A page's text with its generated block removed: the hand-written part, which no generator checks.
 */
function readHandWrittenText(page: string): string {
  const text = readFileSync(join(cliDocsDirectory, page), 'utf8');
  const start = text.indexOf(generatedStart);
  const end = text.indexOf(generatedEnd);
  return start === -1 || end === -1
    ? text
    : text.slice(0, start) + text.slice(end + generatedEnd.length);
}

/**
 * The flags a page may name: its command's own, its subcommands' and the global flags; for a page
 * that is not a command's, every command's.
 */
function listKnownFlags(page: string): Set<string> {
  const path = page.startsWith('commands/') ? page.slice(9, -3) : undefined;
  const pageCommands = commands.filter(
    (command) =>
      path === undefined ||
      toPageFileName(command.path) === `${path}.md` ||
      toPageFileName(command.path).startsWith(`${path}-`),
  );
  return new Set([
    ...globalFlagNames,
    ...pageCommands.flatMap((command) => command.options.map((option) => option.long)),
  ]);
}

/**
 * The registered command a code span or code line names (`stainlex schema --result` names
 * `schema`), or undefined when it names none.
 */
function findNamedCommandPath(code: string): string | undefined {
  const words = (invocationPattern.exec(code)?.[1] ?? '').trim().split(' ');
  const paths = words.map((_word, index) => words.slice(0, index + 1).join(' '));
  return paths.filter((path) => commandsByPath.has(path)).pop();
}

/**
 * The part of a code span or line from its stainlex invocation on: the flags before it (`npx --yes`) belong to
 * another program.
 */
function sliceFromInvocation(code: string): string {
  return code.slice(Math.max(0, code.search(invocationPattern)));
}

/**
 * Whether a code span or fenced line runs one of {@link otherProgramNames}, after an optional `$ ` prompt.
 */
function isOtherProgramLine(code: string): boolean {
  const program = /^\s*(?:\$ )?([\w.-]+)/u.exec(code)?.[1];
  return program !== undefined && otherProgramNames.has(program);
}

/**
 * The flags a command accepts: its own, its parents' and the global flags.
 */
function listFlagsOfCommand(path: string): Set<string> {
  const words = path.split(' ');
  const lineage = words.map((_word, index) => words.slice(0, index + 1).join(' '));
  return new Set([
    ...globalFlagNames,
    ...lineage.flatMap((ancestor) =>
      (commandsByPath.get(ancestor)?.options ?? []).map((option) => option.long),
    ),
  ]);
}

/**
 * The flags in a page's hand-written text that the CLI does not have.
 *
 * @remarks
 * A flag in a code span or code line that also names a `stainlex <path>` command is checked
 * against that command, its parents and the global flags, so it may appear on any page. Any other
 * flag is checked against the page's own command and the global flags, except in another program's command line
 * ({@link otherProgramNames}) and in a file listing ({@link fileListingLanguages}), which name no stainlex flag.
 *
 * @param page - the page, relative to `docs/cli`.
 * @param text - the page's hand-written text.
 */
function findUnknownFlags(page: string, text: string): string[] {
  const unknown: string[] = [];
  const checkAgainst = (code: string, known: Set<string>): void => {
    unknown.push(...(code.match(flagPattern) ?? []).filter((flag) => !known.has(flag)));
  };
  let fenceLanguage: string | undefined;
  let isContinued = false;
  const readFencedLine = (line: string, language: string): string => {
    if (fileListingLanguages.has(language)) {
      return '';
    }
    const fencedPath = findNamedCommandPath(line);
    const isOtherProgram = isContinued || isOtherProgramLine(line);
    isContinued = isOtherProgram && line.trimEnd().endsWith('\\');
    if (fencedPath !== undefined) {
      checkAgainst(sliceFromInvocation(line), listFlagsOfCommand(fencedPath));
      return '';
    }
    return isOtherProgram ? '' : line;
  };
  const bareLines = text.split('\n').map((line) => {
    // A block inside a list is indented.
    if (line.trimStart().startsWith('```')) {
      fenceLanguage = fenceLanguage === undefined ? line.trim().slice(3).trim() : undefined;
      isContinued = false;
      return '';
    }
    if (fenceLanguage !== undefined) {
      return readFencedLine(line, fenceLanguage);
    }
    return line.replace(/`([^`]+)`/gu, (span, code: string) => {
      const spanPath = findNamedCommandPath(code);
      if (spanPath !== undefined) {
        checkAgainst(sliceFromInvocation(code), listFlagsOfCommand(spanPath));
        return '';
      }
      return isOtherProgramLine(code) ? '' : span;
    });
  });
  checkAgainst(bareLines.join('\n'), listKnownFlags(page));
  return unknown;
}

/**
 * Whether `words`, as written after `stainlex `, name a registered command, and for a command with
 * subcommands, a registered one of them.
 */
function isRegisteredCommandLine(words: readonly string[]): boolean {
  let command: ICliCommandDoc | undefined;
  for (const word of words) {
    const path = [command?.path, word].filter((part) => part !== undefined).join(' ');
    const next = commandsByPath.get(path);
    if (next === undefined) {
      return command?.subcommands.length === 0;
    }
    command = next;
  }
  return command !== undefined;
}

/** The golden list of resolved effects: every command and option in registry order, with its classification. */
const goldenEffectsPath = fileURLToPath(
  new URL('../constants/command-effects.golden.json', import.meta.url),
);

/**
 * Every command's entry in the groups, by path.
 */
function mapEntries(groups: readonly ICliCommandGroup[]): Map<string, ICliCommandEntry> {
  return new Map(
    groups.flatMap((group) => group.commands).map((entry) => [entry.path, entry] as const),
  );
}

/**
 * The registered options and global flags that have no classification, as `<path> <flag>` (a global flag as
 * `stainlex <flag>`): each one is unservable, and the reference fails on it (D211).
 */
function findUnclassifiedOptions(
  described: readonly ICliCommandDoc[],
  groups: readonly ICliCommandGroup[],
): string[] {
  const entries = mapEntries(groups);
  const classifiedGlobals = new Set(globalOptionEffects.map((optionEffect) => optionEffect.long));
  return [
    ...described.flatMap((command) => {
      const classified = new Set(
        (entries.get(command.path)?.optionEffects ?? []).map((optionEffect) => optionEffect.long),
      );
      return command.options
        .filter((option) => !classified.has(option.long))
        .map((option) => `${command.path} ${option.long}`);
    }),
    ...globalOptions
      .filter((option) => !option.builtIn && !classifiedGlobals.has(option.long))
      .map((option) => `stainlex ${option.long}`),
  ];
}

/**
 * The option effects that name an option their command does not register, as `<path> <flag>`.
 */
function findStrayOptionEffects(
  described: readonly ICliCommandDoc[],
  groups: readonly ICliCommandGroup[],
): string[] {
  const describedByPath = new Map(described.map((command) => [command.path, command]));
  return groups
    .flatMap((group) => group.commands)
    .flatMap((entry) => {
      const registered = new Set(
        (describedByPath.get(entry.path)?.options ?? []).map((option) => option.long),
      );
      return entry.optionEffects
        .filter((optionEffect) => !registered.has(optionEffect.long))
        .map((optionEffect) => `${entry.path} ${optionEffect.long}`);
    });
}

/** The pseudo-path the golden list files the global flags under. */
const globalFlagsPath = '(global flags)';

/**
 * Every command in registry order with its effect and each of its options in registration order with its
 * classification, then the global flags under {@link globalFlagsPath}: the shape of `command-effects.golden.json`.
 */
function resolveEffects(): ICliCommandEntry[] {
  const entries = mapEntries(cliCommandGroups);
  return [
    ...commands.map((command) => {
      const entry = entries.get(command.path);
      return {
        path: command.path,
        effect: entry?.effect ?? null,
        optionEffects: command.options.flatMap((option) =>
          (entry?.optionEffects ?? []).filter((optionEffect) => optionEffect.long === option.long),
        ),
      };
    }),
    { path: globalFlagsPath, effect: null, optionEffects: globalOptionEffects },
  ];
}

/** The generated block of one page, at a stainlex version. */
function renderBlock(relativePath: string, version = stainlexVersion): string {
  const pages = planPages(commands, globalOptions, cliCommandGroups, { ...mcpDocs, version });
  return pages.find((page) => page.relativePath === relativePath)?.block ?? '';
}

describe('the CLI reference', () => {
  it('has a page for every registered command', () => {
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) {
      const page = join(cliDocsDirectory, 'commands', toPageFileName(command.path));
      expect(existsSync(page), `docs/cli/commands/${toPageFileName(command.path)}`).toBe(true);
    }
  });

  it('has no page for a command that is not registered', () => {
    const registered = new Set(commands.map((command) => toPageFileName(command.path)));
    const pages = readdirSync(join(cliDocsDirectory, 'commands')).filter(
      (name) => name !== 'index.md',
    );

    expect(pages.filter((name) => !registered.has(name))).toEqual([]);
  });

  it('keeps every generated block current (run pnpm docs:cli)', () => {
    for (const page of planPages(commands, globalOptions, cliCommandGroups, mcpDocs)) {
      const file = join(repositoryRoot, ...page.relativePath.split('/'));
      const text = readFileSync(file, 'utf8');

      expect(replaceGeneratedBlock(text, page.block, page.relativePath), page.relativePath).toBe(
        text,
      );
    }
  });

  it('puts every registered command in exactly one group, and names no command that is not registered', () => {
    const grouped = cliCommandGroups.flatMap((group) => group.commands.map((entry) => entry.path));

    expect(
      commands.map((command) => command.path).filter((path) => !grouped.includes(path)),
    ).toEqual([]);
    expect(grouped.filter((path) => !commandsByPath.has(path))).toEqual([]);
    expect(grouped.filter((path, index) => grouped.indexOf(path) !== index)).toEqual([]);
  });

  it('prints no default for an option whose default is null or unset', () => {
    const [command] = commands;
    const option = { ...globalOptions[1], flags: '--x <y>', long: '--x', description: 'x' };
    const block = (defaultValue: null | undefined): string =>
      renderCommandBlock(
        { ...command, options: [{ ...option, defaultValue }] } as ICliCommandDoc,
        globalOptions,
        commandsByPath,
      );

    expect(block(null)).not.toContain('default:');
    expect(block(undefined)).not.toContain('default:');
    for (const page of planPages(commands, globalOptions, cliCommandGroups, mcpDocs)) {
      expect(page.block, page.relativePath).not.toMatch(/default: `?(null|undefined)/u);
    }
  });

  it('names only flags that exist, bare ones on the page command, qualified ones on theirs', () => {
    for (const page of listCliPages()) {
      expect(findUnknownFlags(page, readHandWrittenText(page)), page).toEqual([]);
    }
  });

  it('accepts a flag named with its command on any page', () => {
    expect(findUnknownFlags('commands/lint.md', 'Run `stainlex schema --result` first.')).toEqual(
      [],
    );
    expect(
      findUnknownFlags('commands/lint.md', '```sh\nstainlex schema --result --format json\n```'),
    ).toEqual([]);
  });

  it('checks a stainlex run through npx from its invocation on', () => {
    expect(
      findUnknownFlags('index.md', '```sh\nnpx --yes @stainlex/cli@0.1.3 monitor run --due\n```'),
    ).toEqual([]);
    expect(
      findUnknownFlags('index.md', '```sh\nnpx --yes @stainlex/cli@0.1.3 monitor run --watch\n```'),
    ).toEqual(['--watch']);
  });

  it('has no unpinned npx @stainlex/cli in a CI snippet', () => {
    const unpinned = listCliPages().flatMap((page) =>
      [
        ...readFileSync(join(cliDocsDirectory, page), 'utf8').matchAll(/^```ya?ml$([^`]*)^```$/gmu),
      ].flatMap(([, snippet = '']) =>
        snippet
          .split('\n')
          .filter((line) => /npx [^#]*@stainlex\/cli(?!@)/u.test(line))
          .map((line) => `${page}: ${line.trim()}`),
      ),
    );

    expect(unpinned).toEqual([]);
  });

  it("skips another program's command line, its continuations and a file listing", () => {
    const guide = [
      '```sh',
      'gcloud scheduler jobs create http monitor \\',
      '  --attempt-deadline=300s',
      'error: --bogus',
      '```',
      'Run `wrangler d1 execute monitor --remote` once.',
      '```bash',
      'gcloud run services replace service.yaml --region=asia-south1',
      '```',
    ].join('\n');

    expect(findUnknownFlags('index.md', guide)).toEqual(['--bogus']);
  });

  it('refuses a flag named with a command that lacks it', () => {
    expect(findUnknownFlags('commands/lint.md', 'Run `stainlex schema --bogus`.')).toEqual([
      '--bogus',
    ]);
    expect(findUnknownFlags('commands/lint.md', '```sh\nstainlex schema --watch\n```')).toEqual([
      '--watch',
    ]);
  });

  it('knows a fenced block inside a list', () => {
    const listed = (command: string): string => `- Do this:

  \`\`\`sh
  ${command}
  \`\`\`
`;
    expect(findUnknownFlags('index.md', listed('npx wrangler d1 execute db --remote'))).toEqual([]);
    expect(findUnknownFlags('index.md', listed('stainlex schema --watch'))).toEqual(['--watch']);
  });

  it('refuses a bare flag the page command lacks', () => {
    expect(findUnknownFlags('commands/schema.md', 'Pass `--bogus`.')).toEqual(['--bogus']);
    expect(findUnknownFlags('commands/schema.md', 'Pass `--watch`.')).toEqual(['--watch']);
    expect(findUnknownFlags('commands/lint.md', 'Pass `--result`.')).toEqual(['--result']);
  });

  it('names only commands the CLI registers', () => {
    for (const page of listCliPages()) {
      const mentions = [...readHandWrittenText(page).matchAll(commandMentionPattern)];

      for (const [, text = ''] of mentions) {
        const words = text.trim().split(' ');
        expect(isRegisteredCommandLine(words), `${page}: stainlex ${text.trim()}`).toBe(true);
      }
    }
  });

  it('fails when any documented option is unclassified (a hidden one is in no tool)', () => {
    expect(findUnclassifiedOptions(commands, cliCommandGroups)).toEqual([]);
    const lint = commands.find((command) => command.path === 'lint');
    const withExtraOption = commands.map((command) =>
      command === lint
        ? { ...command, options: [...command.options, { ...command.options[0], long: '--bogus' }] }
        : command,
    ) as ICliCommandDoc[];

    expect(findUnclassifiedOptions(withExtraOption, cliCommandGroups)).toEqual(['lint --bogus']);
  });

  it('fails when an option effect names an option the command lacks', () => {
    expect(findStrayOptionEffects(commands, cliCommandGroups)).toEqual([]);
    const withStrayEffect = cliCommandGroups.map((group) => ({
      ...group,
      commands: group.commands.map((entry) =>
        entry.path === 'schema'
          ? {
              ...entry,
              optionEffects: [
                ...entry.optionEffects,
                { ...entry.optionEffects[0], long: '--watch' },
              ],
            }
          : entry,
      ),
    })) as ICliCommandGroup[];

    expect(findStrayOptionEffects(commands, withStrayEffect)).toEqual(['schema --watch']);
  });

  it('matches the golden list of resolved effects', () => {
    const golden: unknown = JSON.parse(readFileSync(goldenEffectsPath, 'utf8'));

    expect(resolveEffects()).toEqual(golden);
  });

  it('gives every group a null effect and every leaf a non-null one', () => {
    const entries = mapEntries(cliCommandGroups);
    for (const command of commands) {
      const effect = entries.get(command.path)?.effect;

      expect(effect, command.path).toEqual(
        command.subcommands.length > 0 ? null : expect.any(String),
      );
    }
  });

  it('gives every servable command a description under 4,096 characters', () => {
    for (const command of commands) {
      expect(command.summary, command.path).not.toBe('');
      expect(command.description.length, command.path).toBeGreaterThan(command.summary.length);
      expect(command.description.length, command.path).toBeLessThan(4096);
    }
  });

  it('renders the lead paragraph from the registration', () => {
    for (const command of commands) {
      const page = `commands/${toPageFileName(command.path)}`;
      const text = readFileSync(join(cliDocsDirectory, page), 'utf8');
      const heading = `# stainlex ${command.path}`;

      expect(
        renderCommandBlock(command, globalOptions, commandsByPath).startsWith(command.description),
        page,
      ).toBe(true);
      expect(text.slice(text.indexOf(heading), text.indexOf(generatedStart)).trim(), page).toBe(
        heading,
      );
    }
  });

  it('renders the agent access line from the effect table', () => {
    const lines: ReadonlyArray<readonly [string, string]> = [
      ['lint', 'the `lint` tool of [`stainlex mcp`](mcp.md), served by default.'],
      [
        'build',
        'the `build` tool of [`stainlex mcp`](mcp.md), served with `--allow write`. Below `--allow remote` it always runs with `--offline`.',
      ],
      [
        'diff',
        'the `diff` tool of [`stainlex mcp`](mcp.md), served by default. Below `--allow remote` it always runs with `--offline`.',
      ],
      [
        'monitor explain',
        'the `monitor_explain` tool of [`stainlex mcp`](mcp.md), served with `--toolsets monitor`.',
      ],
      [
        'monitor dashboard',
        'the `monitor_dashboard` tool of [`stainlex mcp`](mcp.md), served with `--allow remote --toolsets monitor`.',
      ],
      ['monitor', 'not served over MCP, because it only groups its subcommands.'],
      [
        'monitor run',
        'not served over MCP, because a check file can send any environment variable to any address. Run it in a terminal or in CI.',
      ],
      ['monitor daemon', 'not served over MCP, because it runs until it is stopped.'],
      ['mcp', 'not served over MCP, because it runs until it is stopped.'],
    ];
    for (const [path, line] of lines) {
      expect(renderBlock(`docs/cli/commands/${toPageFileName(path)}`), path).toContain(
        `\n**Agent access:** ${line}\n`,
      );
    }
  });

  it('lists every tool on the mcp page and nothing that is not served', () => {
    const rows = [...renderBlock(mcpPagePath).matchAll(/^\| `(\w+)` \|/gmu)].map(
      ([, name]) => name,
    );

    expect(rows).toHaveLength(25);
    expect(rows).toContain('release_status');
    expect(rows).not.toContain('monitor_daemon');
    expect(renderBlock(mcpPagePath)).toContain(
      '| `build` | [`stainlex build`](build.md) | `build-and-release` | `write` |\n',
    );
  });

  it('renders the pinned install lines between release-please markers', () => {
    const block = renderBlock(mcpPagePath, '9.8.7');
    const start = block.indexOf('<!-- x-release-please-start-version -->');
    const end = block.indexOf('<!-- x-release-please-end -->');
    const installLines = block.slice(start, end);

    expect(start).toBeGreaterThan(-1);
    expect(installLines).toContain(
      'claude mcp add --transport stdio --scope project stainlex -- npx -y @stainlex/cli@9.8.7 mcp\n',
    );
    expect(installLines).toContain('code --add-mcp ');
    expect(installLines).toContain('{workspaceFolder}"');
    expect(block.replace(installLines, '')).not.toContain('@stainlex/cli@');
    for (const [, json = ''] of installLines.matchAll(/```json\n([\s\S]*?)```/gu)) {
      expect(json).toContain('"@stainlex/cli@9.8.7"');
      expect(() => JSON.parse(json) as unknown).not.toThrow();
    }
  });

  it('installs VS Code from the shared .mcp.json first, and from its user profile second', () => {
    const block = renderBlock(mcpPagePath);
    const shared = block.indexOf(
      'VS Code and any other client that reads `.mcp.json` in the repository:',
    );
    const profile = block.indexOf('VS Code, for your user profile instead:');

    expect(shared).toBeGreaterThan(block.indexOf('claude mcp add'));
    expect(profile).toBeGreaterThan(shared);
    expect(block.slice(shared, profile)).toContain('"mcpServers"');
    expect(block.slice(profile)).toContain('code --add-mcp ');
  });

  it('keeps --check green after release-please bumps the version', () => {
    const config = readFileSync(join(repositoryRoot, 'release-please-config.json'), 'utf8');
    const page = readFileSync(join(repositoryRoot, mcpPagePath), 'utf8');
    const collector = new DiagnosticCollector(diagnosticCatalogue);
    const updater = new ExtraFilesUpdaterService(new ReleaseJsonService(), new YamlSourceService());
    const bumped = updater.update(mcpPagePath, page, '9.8.7', collector);

    expect(config).toContain(`"${mcpPagePath}"`);
    expect(collector.list()).toEqual([]);
    expect(bumped).not.toBe(page);
    expect(replaceGeneratedBlock(bumped, renderBlock(mcpPagePath, '9.8.7'), mcpPagePath)).toBe(
      bumped,
    );
  });

  it('gives a reason to every command that is never served, and to no other', () => {
    for (const entry of cliCommandGroups.flatMap((group) => group.commands)) {
      expect(entry.unservedReason !== undefined, entry.path).toBe(
        entry.effect === CommandEffect.unservable,
      );
    }
  });
});
