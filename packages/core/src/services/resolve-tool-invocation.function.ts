import { type IToolchain, ToolchainKind } from '@stainlex/writer-kit';

import type { IToolInvocation } from '../interfaces/i-tool-invocation.js';

/** A program that is a Node script, as npm's CLI and a package manager's own entry file are. */
const nodeScriptPattern = /\.[cm]?js$/i;

/**
 * Works out what to start for a command: Node with the script when its toolchain resolves to a Node script, which
 * pnpm and Yarn do on Windows, else the program itself.
 *
 * @param toolchain - finds the toolchain's program.
 * @param kind - the toolchain the command runs on.
 * @param args - the command's arguments.
 * @returns the executable to start and its arguments.
 * @throws ToolchainNotFoundException when the toolchain is not installed.
 */
export function resolveToolInvocation(
  toolchain: IToolchain,
  kind: ToolchainKind,
  args: readonly string[],
): IToolInvocation {
  const program = toolchain.resolve(kind);
  return nodeScriptPattern.test(program)
    ? { command: toolchain.resolve(ToolchainKind.nodePackage), args: [program, ...args] }
    : { command: program, args };
}
