// Renders the generated parts of the CLI reference (`docs/cli/`) from the command records
// `CliProgramService.describeCommands()` returns, and keeps them current on disk.
//
// Only the text between `<!-- generated:start -->` and `<!-- generated:end -->` is ever written to
// an existing page; everything outside the markers is hand-written (F42). A page that does not
// exist is created as a skeleton with front-matter, the marker block and empty hand-written
// headings. The `group` and `order` front-matter keys of a command page are generated too. Output is deterministic: registration order, LF line endings, no wrapping.

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { renderAgentAccessLine, renderInstallLines, renderToolTable } from './mcp-docs-render.mjs';

/** Opens the generated block of a page. */
export const generatedStart = '<!-- generated:start -->';
/** Closes the generated block of a page. */
export const generatedEnd = '<!-- generated:end -->';
/** The hand-written headings a command page starts with, each followed by a TODO line. */
const handWrittenHeadings = ['Rules', 'Examples', 'Exit codes', 'See also'];

/**
 * The file name of a command's page, for example `monitor import runscope` is `monitor-import-runscope.md`.
 *
 * @param {string} path the command's full path
 * @returns {string} the file name
 */
export function toPageFileName(path) {
  return `${path.replaceAll(' ', '-')}.md`;
}

/**
 * The default of an option as the page prints it, or nothing for an unset default, `false` and an
 * empty list.
 *
 * @param {import('../src/interfaces/i-cli-option-doc.js').ICliOptionDoc} option
 * @returns {string | undefined} the text after `default: `
 */
function describeDefault(option) {
  if (option.defaultDescription !== undefined) {
    return option.defaultDescription;
  }
  const { defaultValue } = option;
  const isUnset = defaultValue === undefined || defaultValue === null || defaultValue === false;
  const isEmptyList = Array.isArray(defaultValue) && defaultValue.length === 0;
  return isUnset || isEmptyList ? undefined : `\`${String(defaultValue)}\``;
}

/**
 * One option as a loose list item: its flags on their own line, then the description with the
 * default, then the choices and whether it is required, each as a paragraph.
 *
 * @param {import('../src/interfaces/i-cli-option-doc.js').ICliOptionDoc} option
 * @returns {string[]} the item's lines
 */
function renderOption(option) {
  const defaultText = describeDefault(option);
  const hasDefaultInText = option.description.includes('(default');
  const description = [
    option.description,
    defaultText === undefined || hasDefaultInText ? '' : ` (default: ${defaultText})`,
  ].join('');
  const paragraphs = [
    description,
    option.choices === undefined ? '' : `Choices: ${option.choices.join(', ')}`,
    option.mandatory ? 'Required' : '',
    option.builtIn ? 'Built in to commander.' : '',
  ].filter((paragraph) => paragraph !== '');
  return [`- \`${option.flags}\``, ...paragraphs.flatMap((paragraph) => ['', `  ${paragraph}`])];
}

/**
 * The flags list: one entry per option.
 *
 * @param {readonly import('../src/interfaces/i-cli-option-doc.js').ICliOptionDoc[]} options
 * @returns {string[]} the section's lines, or none when there are no options
 */
function renderFlags(options) {
  return options.length === 0
    ? []
    : ['**Flags**', '', ...options.flatMap((option) => [...renderOption(option), ''])];
}

/**
 * The usage line: the program, the command path, its arguments, and `[flags]`.
 *
 * @param {import('../src/interfaces/i-cli-command-doc.js').ICliCommandDoc} command
 * @returns {string} the line
 */
function renderUsage(command) {
  const argumentNames = command.arguments.map((argument) => {
    const name = argument.variadic ? `${argument.name}...` : argument.name;
    return argument.required ? `<${name}>` : `[${name}]`;
  });
  const parts = [
    'stainlex',
    command.path,
    ...(command.subcommands.length > 0 ? ['<command>'] : []),
    ...argumentNames,
    ...(command.options.length > 0 || command.subcommands.length === 0 ? ['[flags]'] : []),
  ];
  return parts.join(' ');
}

/**
 * The generated block of a command page (without the markers): the lead paragraph, usage, arguments, subcommands,
 * flags and the pointer to the global flags.
 *
 * @param {import('../src/interfaces/i-cli-command-doc.js').ICliCommandDoc} command
 * @param {readonly import('../src/interfaces/i-cli-option-doc.js').ICliOptionDoc[]} globalOptions
 * @param {ReadonlyMap<string, import('../src/interfaces/i-cli-command-doc.js').ICliCommandDoc>} commandsByPath
 * @returns {string} the block, ending in a newline
 */
export function renderCommandBlock(command, globalOptions, commandsByPath) {
  const argumentLines = command.arguments.map(
    (argument) => `- \`${argument.name}\`: ${argument.description}`,
  );
  const subcommandLines = command.subcommands.map(
    (path) =>
      `- [\`stainlex ${path}\`](${toPageFileName(path)}): ${commandsByPath.get(path)?.summary ?? ''}`,
  );
  const globalNames = globalOptions
    .filter((option) => option.long !== '--version')
    .map((option) => `\`${option.long}\``)
    .join(', ');
  const lines = [
    command.description,
    '',
    '**Usage**',
    '',
    '```sh',
    renderUsage(command),
    '```',
    '',
    ...(argumentLines.length > 0 ? ['**Arguments**', '', ...argumentLines, ''] : []),
    ...(subcommandLines.length > 0 ? ['**Subcommands**', '', ...subcommandLines, ''] : []),
    ...renderFlags(command.options),
    '**Global flags**',
    '',
    `Every command also takes the [global flags](../global-flags.md): ${globalNames}.`,
  ];
  return `${lines.join('\n')}\n`;
}

/**
 * The generated block of `global-flags.md` (without the markers).
 *
 * @param {readonly import('../src/interfaces/i-cli-option-doc.js').ICliOptionDoc[]} globalOptions
 * @returns {string} the block, ending in a newline
 */
export function renderGlobalFlagsBlock(globalOptions) {
  return `${renderFlags(globalOptions).join('\n').trimEnd()}\n`;
}

/**
 * The command map: one small table per group, in group order, each row linking a command's page.
 *
 * @param {readonly import('../src/interfaces/i-cli-command-doc.js').ICliCommandDoc[]} commands
 * @param {readonly import('../src/interfaces/i-cli-command-group.js').ICliCommandGroup[]} groups
 * @param {string} linkPrefix what the page's links to command pages start with
 * @returns {string} the block, ending in a newline
 */
export function renderCommandMapBlock(commands, groups, linkPrefix) {
  const commandsByPath = new Map(commands.map((command) => [command.path, command]));
  const tables = [...groups]
    .sort((first, second) => first.order - second.order)
    .map((group) => {
      const rows = group.commands.map(({ path }) => {
        const text = (commandsByPath.get(path)?.summary ?? '').replaceAll('|', '\\|');
        return `| [\`stainlex ${path}\`](${linkPrefix}${toPageFileName(path)}) | ${text} |`;
      });
      return [`### ${group.name}`, '', '| Command | What it does |', '|---|---|', ...rows].join(
        '\n',
      );
    });
  return `${tables.join('\n\n')}\n`;
}

/**
 * Checks every command is in exactly one group and every grouped path is a command.
 *
 * @param {readonly import('../src/interfaces/i-cli-command-doc.js').ICliCommandDoc[]} commands
 * @param {readonly import('../src/interfaces/i-cli-command-group.js').ICliCommandGroup[]} groups
 * @returns {void}
 * @throws {Error} naming each command without a group, each grouped path that is not a command and
 *   each path in two groups.
 */
function assertGroupsCoverCommands(commands, groups) {
  const grouped = groups.flatMap((group) => group.commands.map((entry) => entry.path));
  const paths = commands.map((command) => command.path);
  const problems = [
    ...paths.filter((path) => !grouped.includes(path)).map((path) => `${path} has no group`),
    ...grouped.filter((path) => !paths.includes(path)).map((path) => `${path} is not a command`),
    ...grouped
      .filter((path, index) => grouped.indexOf(path) !== index)
      .map((path) => `${path} is in two groups`),
  ];
  if (problems.length > 0) {
    throw new Error(`cliCommandGroups: ${problems.join('; ')}.`);
  }
}

/**
 * A new page: front-matter, the heading, the marker block and the given hand-written part.
 *
 * @param {{ title: string, description: string, order: number, group?: string, block: string, body: string }} page
 * @returns {string} the page's text
 */
function renderSkeleton(page) {
  return [
    '---',
    `title: ${page.title}`,
    `description: ${JSON.stringify(page.description)}`,
    `order: ${page.order}`,
    ...(page.group === undefined ? [] : [`group: ${page.group}`]),
    '---',
    '',
    `# ${page.title}`,
    '',
    generatedStart,
    page.block.trimEnd(),
    generatedEnd,
    '',
    page.body.trimEnd(),
    '',
  ].join('\n');
}

/**
 * The hand-written headings of a new command page, each with the TODO the prose lanes replace.
 *
 * @returns {string} the headings and TODO lines
 */
function renderCommandBody() {
  return handWrittenHeadings
    .map((heading) => `## ${heading}\n\nTODO: write this section.\n`)
    .join('\n');
}

/**
 * What a command page says about `stainlex mcp`: the command's agent access and, on the `mcp` page, the tools and the
 * install lines.
 *
 * @param {string} path the command's full path
 * @param {import('../src/interfaces/i-cli-mcp-docs.js').ICliMcpDocs} mcpDocs
 * @returns {string} the text after the command's own block, ending in a newline
 * @throws {Error} when the command has no access record.
 */
function renderMcpBlock(path, mcpDocs) {
  const access = mcpDocs.accesses.find((candidate) => candidate.path === path);
  if (access === undefined) {
    throw new Error(`${path} has no agent access record.`);
  }
  const mcpPageLines = [
    '',
    ...renderToolTable(mcpDocs.accesses, toPageFileName),
    '',
    ...renderInstallLines(mcpDocs.version),
  ];
  return ['', renderAgentAccessLine(access), ...(path === 'mcp' ? mcpPageLines : []), ''].join(
    '\n',
  );
}

/**
 * Every page the generator owns a block of, with the block and a skeleton for a missing page.
 *
 * @param {readonly import('../src/interfaces/i-cli-command-doc.js').ICliCommandDoc[]} commands
 * @param {readonly import('../src/interfaces/i-cli-option-doc.js').ICliOptionDoc[]} globalOptions
 * @param {readonly import('../src/interfaces/i-cli-command-group.js').ICliCommandGroup[]} groups
 * @param {import('../src/interfaces/i-cli-mcp-docs.js').ICliMcpDocs} mcpDocs what the pages say about `stainlex mcp`
 * @returns {{ relativePath: string, block: string, skeleton: string, frontMatter?: Record<string, string | number> }[]} the pages, POSIX paths under the repository; a command page also carries the front-matter keys the generator owns
 * @throws {Error} when a command has no group or a group names no command.
 */
export function planPages(commands, globalOptions, groups, mcpDocs) {
  assertGroupsCoverCommands(commands, groups);
  const commandsByPath = new Map(commands.map((command) => [command.path, command]));
  const commandPages = commands.map((command) => {
    const block = `${renderCommandBlock(command, globalOptions, commandsByPath)}${renderMcpBlock(command.path, mcpDocs)}`;
    const group = groups.find((candidate) =>
      candidate.commands.some((entry) => entry.path === command.path),
    );
    const order = (group?.commands.findIndex((entry) => entry.path === command.path) ?? 0) + 1;
    return {
      relativePath: `docs/cli/commands/${toPageFileName(command.path)}`,
      block,
      frontMatter: { order, group: group?.name ?? '' },
      skeleton: renderSkeleton({
        title: `stainlex ${command.path}`,
        description: command.summary,
        order,
        group: group?.name,
        block,
        body: renderCommandBody(),
      }),
    };
  });
  const globalBlock = renderGlobalFlagsBlock(globalOptions);
  const indexBlock = renderCommandMapBlock(commands, groups, 'commands/');
  const mapBlock = renderCommandMapBlock(commands, groups, '');
  return [
    {
      relativePath: 'docs/cli/index.md',
      block: indexBlock,
      skeleton: renderSkeleton({
        title: 'stainlex CLI reference',
        description: 'Every stainlex command and flag, generated from the command line itself.',
        order: 1,
        block: indexBlock,
        body: '## Topics\n\n- [Global flags](global-flags.md)\n- [Commands](commands/index.md)\n\nTODO: list the other topic pages and the later-phase commands.\n',
      }),
    },
    {
      relativePath: 'docs/cli/global-flags.md',
      block: globalBlock,
      skeleton: renderSkeleton({
        title: 'Global flags',
        description: 'The flags every stainlex command takes, before or after the command.',
        order: 2,
        block: globalBlock,
        body: 'TODO: write how the global flags combine with command flags.\n',
      }),
    },
    {
      relativePath: 'docs/cli/commands/index.md',
      block: mapBlock,
      skeleton: renderSkeleton({
        title: 'stainlex commands',
        description: 'One page per stainlex command.',
        order: 1,
        block: mapBlock,
        body: '',
      }),
    },
    ...commandPages,
  ];
}

/**
 * Replaces the text between the markers of an existing page.
 *
 * @param {string} text the page's text
 * @param {string} block the new generated block
 * @param {string} relativePath the page, for the error
 * @returns {string} the page with its generated block replaced
 * @throws {Error} when the page lacks either marker.
 */
export function replaceGeneratedBlock(text, block, relativePath) {
  const start = text.indexOf(generatedStart);
  const end = text.indexOf(generatedEnd);
  if (start === -1 || end === -1 || end < start) {
    throw new Error(`${relativePath}: the generated:start and generated:end markers are missing.`);
  }
  return `${text.slice(0, start + generatedStart.length)}\n${block.trimEnd()}\n${text.slice(end)}`;
}

/**
 * Sets the front-matter keys the generator owns, adding a key the page lacks.
 *
 * @param {string} text the page's text, which starts with its front-matter
 * @param {Record<string, string | number>} keys each key and its value
 * @returns {string} the page with those keys set
 */
export function replaceFrontMatterKeys(text, keys) {
  const end = text.indexOf('\n---', 4);
  let head = text.slice(0, end);
  for (const [key, value] of Object.entries(keys)) {
    const pattern = new RegExp(`^${key}: .*$`, 'mu');
    head = pattern.test(head)
      ? head.replace(pattern, () => `${key}: ${value}`)
      : `${head}\n${key}: ${value}`;
  }
  return head + text.slice(end);
}

/**
 * Brings every page's generated block up to date, or only reports the stale ones.
 *
 * @param {string} root the repository root the pages live under
 * @param {readonly { relativePath: string, block: string, skeleton: string, frontMatter?: Record<string, string | number> }[]} pages from {@link planPages}
 * @param {boolean} isCheck when true, nothing is written
 * @returns {Promise<string[]>} the pages that were stale or missing
 */
export async function syncPages(root, pages, isCheck) {
  const stale = [];
  for (const page of pages) {
    const file = join(root, ...page.relativePath.split('/'));
    const current = existsSync(file) ? await readFile(file, 'utf8') : undefined;
    const next =
      current === undefined
        ? page.skeleton
        : replaceFrontMatterKeys(
            replaceGeneratedBlock(current, page.block, page.relativePath),
            page.frontMatter ?? {},
          );
    if (next !== current) {
      stale.push(page.relativePath);
      if (!isCheck) {
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, next);
      }
    }
  }
  return stale;
}
