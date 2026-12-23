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
import { cliCommandGroups } from '../constants/cli-command-groups.constant.js';
import type { ICliCommandDoc } from '../interfaces/i-cli-command-doc.js';
import {
  CapturingReporter,
  createCliProgramServiceOverUncalledCore,
} from './cli-program.spec-support.js';

const repositoryRoot = fileURLToPath(new URL('../../../../', import.meta.url));
const cliDocsDirectory = join(repositoryRoot, 'docs', 'cli');
const program = createCliProgramServiceOverUncalledCore(new CapturingReporter());
const commands = program.describeCommands();
const globalOptions = program.describeGlobalOptions();
const commandsByPath = new Map(commands.map((command) => [command.path, command]));
const globalFlagNames = new Set(globalOptions.map((option) => option.long));
const flagPattern = /(?<![\w-])--[a-z][\w-]*/gu;
const commandMentionPattern = /(?:^|`)(?:\$ )?stainlex ((?:[a-z][\w-]* ?)+)/gmu;
/** A stainlex invocation, bare or through npx (`npx --yes @stainlex/cli@0.1.3 monitor run`): the words are its command. */
const invocationPattern = /(?:stainlex|@stainlex\/cli(?:@[\w.-]+)?)((?: [a-z][\w-]*)+)/u;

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
    if (line.startsWith('```')) {
      fenceLanguage = fenceLanguage === undefined ? line.slice(3).trim() : undefined;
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
    for (const page of planPages(commands, globalOptions, cliCommandGroups)) {
      const file = join(repositoryRoot, ...page.relativePath.split('/'));
      const text = readFileSync(file, 'utf8');

      expect(replaceGeneratedBlock(text, page.block, page.relativePath), page.relativePath).toBe(
        text,
      );
    }
  });

  it('puts every registered command in exactly one group, and names no command that is not registered', () => {
    const grouped = cliCommandGroups.flatMap((group) => group.commands);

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
    for (const page of planPages(commands, globalOptions, cliCommandGroups)) {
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
});
