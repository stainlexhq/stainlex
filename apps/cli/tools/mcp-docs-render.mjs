// Renders what the generated docs say about `stainlex mcp`: each command page's agent access line, the tool table and
// the install lines pinned to the released version. Everything comes from the CLI registry and `stainlexVersion`, and
// output is deterministic: registry order, LF line endings.

/** Opens the lines release-please rewrites the version on (its generic updater's block marker). */
export const versionBlockStart = '<!-- x-release-please-start-version -->';
/** Closes the lines release-please rewrites the version on. */
export const versionBlockEnd = '<!-- x-release-please-end -->';

/**
 * How an agent gets a command, as one line: the tool, the flags that serve it and what is forced on it; or why it is
 * not served.
 *
 * @param {import('../src/interfaces/i-mcp-command-access.js').IMcpCommandAccess} access
 * @returns {string} the line
 */
export function renderAgentAccessLine(access) {
  if (access.toolName === null) {
    const reason = access.isGroup
      ? 'it only groups its subcommands'
      : 'it runs until it is stopped';
    return `**Agent access:** not served over MCP, because ${reason}.`;
  }
  const flags = [
    ...(access.access === 'read' ? [] : [`--allow ${access.access}`]),
    ...(access.isDefaultToolset ? [] : [`--toolsets ${access.toolset}`]),
  ].join(' ');
  const served = flags === '' ? 'served by default' : `served with \`${flags}\``;
  const forced =
    access.forcedArguments.length === 0
      ? ''
      : ` Below \`--allow remote\` it always runs with \`${access.forcedArguments.join(' ')}\`.`;
  return `**Agent access:** the \`${access.toolName}\` tool of [\`stainlex mcp\`](mcp.md), ${served}.${forced}`;
}

/**
 * The table of every tool: its command, its toolset and the lowest `--allow` level that serves it.
 *
 * @param {readonly import('../src/interfaces/i-mcp-command-access.js').IMcpCommandAccess[]} accesses
 * @param {(path: string) => string} toPageFileName the file name of a command's page
 * @returns {string[]} the section's lines
 */
export function renderToolTable(accesses, toPageFileName) {
  return [
    '**Tools**',
    '',
    '| Tool | Command | Toolset | Lowest `--allow` |',
    '|---|---|---|---|',
    ...accesses
      .filter((access) => access.toolName !== null)
      .map(
        (access) =>
          `| \`${access.toolName}\` | [\`stainlex ${access.path}\`](${toPageFileName(access.path)}) | \`${access.toolset}\` | \`${access.access}\` |`,
      ),
  ];
}

/**
 * The install lines for each client, pinned to a version between release-please's markers, so the release PR bumps
 * them together with `stainlexVersion`.
 *
 * @param {string} version the released stainlex version
 * @returns {string[]} the section's lines
 * @remarks
 * Each line holds at most one version, because release-please rewrites only the first on a line. Cursor's install
 * link is left out for the same reason: it carries the version in base64, where release-please cannot bump it.
 */
export function renderInstallLines(version) {
  const packageName = `@stainlex/cli@${version}`;
  const server = `{"name":"stainlex","type":"stdio","command":"npx","args":["-y","${packageName}","mcp"]}`;
  const renderConfig = (args) => [
    '```json',
    '{',
    '  "mcpServers": {',
    '    "stainlex": {',
    '      "type": "stdio",',
    '      "command": "npx",',
    `      "args": [${args.map((argument) => JSON.stringify(argument)).join(', ')}]`,
    '    }',
    '  }',
    '}',
    '```',
  ];
  return [
    '**Install**',
    '',
    'Add `--allow` or `--toolsets` after `mcp` to widen what the agent gets.',
    '',
    versionBlockStart,
    'Claude Code, for everyone who works on the repository:',
    '',
    '```sh',
    `claude mcp add --transport stdio --scope project stainlex -- npx -y ${packageName} mcp`,
    '```',
    '',
    'VS Code and any other client that reads `.mcp.json` in the repository:',
    '',
    ...renderConfig(['-y', packageName, 'mcp']),
    '',
    'Cursor, in `.cursor/mcp.json`:',
    '',
    ...renderConfig(['-y', packageName, 'mcp', '--cwd', '${workspaceFolder}']),
    '',
    'VS Code, for your user profile instead:',
    '',
    '```sh',
    `code --add-mcp '${server}'`,
    '```',
    '',
    'The same from PowerShell:',
    '',
    '```powershell',
    `code --add-mcp '${server.replaceAll('"', '\\"')}'`,
    '```',
    versionBlockEnd,
    '',
    'An agent with a shell can install the skill instead, and run the commands itself:',
    '',
    '```sh',
    'npx skills add stainlexhq/stainlex',
    '```',
  ];
}
