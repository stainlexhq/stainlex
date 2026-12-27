import type { IMcpCommandAccess } from '../src/interfaces/i-mcp-command-access.js';

/** Opens the lines release-please rewrites the version on. */
export const versionBlockStart: string;
/** Closes the lines release-please rewrites the version on. */
export const versionBlockEnd: string;

/** How an agent gets a command, or why it is not served, as one line. */
export function renderAgentAccessLine(access: IMcpCommandAccess): string;

/** The table of every tool, its command, toolset and lowest `--allow` level. */
export function renderToolTable(
  accesses: readonly IMcpCommandAccess[],
  toPageFileName: (path: string) => string,
): string[];

/** The install lines for each client, pinned to a version between release-please's markers. */
export function renderInstallLines(version: string): string[];
