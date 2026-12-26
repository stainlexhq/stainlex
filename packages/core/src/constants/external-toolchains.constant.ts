import type { ToolchainKind } from '@stainlex/writer-kit';

import type { IExternalToolchain } from '../interfaces/i-external-toolchain.js';

/**
 * The toolchains resolved from the user's machine; `nodePackage` is stainlex's own Node and
 * `builtBinary` a program a driver compile wrote, so neither is one.
 */
export type ExternalToolchainKind = Exclude<
  ToolchainKind,
  ToolchainKind.nodePackage | ToolchainKind.builtBinary
>;

/**
 * Where each external toolchain comes from and how to install it. Python is installed through uv,
 * so its install hint is `uv python install`. pyright comes from npm (stack decisions v3, S10), whose
 * package is a Node script and not an executable, so its hint names the variable that points at it.
 */
export const externalToolchains: Readonly<Record<ExternalToolchainKind, IExternalToolchain>> = {
  python: {
    tool: 'Python',
    executableNames: ['python3', 'python'],
    environmentVariable: 'STAINLEX_TOOLCHAIN_PYTHON',
    installHint: 'Install it with `uv python install`.',
  },
  uv: {
    tool: 'uv',
    executableNames: ['uv'],
    environmentVariable: 'STAINLEX_TOOLCHAIN_UV',
    installHint: 'Install uv from https://astral.sh/uv.',
  },
  go: {
    tool: 'Go',
    executableNames: ['go'],
    environmentVariable: 'STAINLEX_TOOLCHAIN_GO',
    installHint: 'Install Go from https://go.dev/dl.',
  },
  deno: {
    tool: 'Deno',
    executableNames: ['deno'],
    environmentVariable: 'STAINLEX_TOOLCHAIN_DENO',
    installHint:
      'In a stainlex checkout run `pnpm seed:deno`; otherwise run `stainlex monitor setup`, which downloads Deno into the cache; or install Deno from https://deno.com.',
  },
  npm: {
    tool: 'npm',
    environmentVariable: 'STAINLEX_TOOLCHAIN_NPM',
    installHint: 'npm ships with Node.js; install Node from https://nodejs.org.',
  },
  pnpm: {
    tool: 'pnpm',
    executableNames: ['pnpm'],
    environmentVariable: 'STAINLEX_TOOLCHAIN_PNPM',
    installHint: 'Install it with `npm install --global pnpm`.',
  },
  yarn: {
    tool: 'Yarn',
    executableNames: ['yarn'],
    environmentVariable: 'STAINLEX_TOOLCHAIN_YARN',
    installHint: 'Install it with `npm install --global yarn`.',
  },
  bash: {
    tool: 'bash',
    executableNames: ['bash'],
    environmentVariable: 'STAINLEX_TOOLCHAIN_BASH',
    installHint: 'Install bash; on Windows, Git for Windows ships one.',
  },
  pyright: {
    tool: 'pyright',
    // No `executableNames`: pyright is never taken from `PATH`, only from `STAINLEX_TOOLCHAIN_PYRIGHT` or the
    // pinned install in the cache (M18 tasks 1350, 1352, 1357).
    environmentVariable: 'STAINLEX_TOOLCHAIN_PYRIGHT',
    installHint:
      'Install it from npm (the `pyright` package) and set STAINLEX_TOOLCHAIN_PYRIGHT to its `index.js`, which runs on Node.',
  },
};

/**
 * Where a Node.js distribution keeps npm's CLI script, relative to the directory of the Node
 * executable: beside it on Windows, under `lib/` one level up on Linux and macOS.
 */
export const npmCliScriptPaths: readonly string[] = [
  'node_modules/npm/bin/npm-cli.js',
  '../lib/node_modules/npm/bin/npm-cli.js',
];

/**
 * Where Git for Windows keeps its bash, relative to the directory of the `git` its default install
 * puts on `PATH` (`Git\cmd\git.exe` beside `Git\bin\bash.exe`), without the Windows extension.
 */
export const gitForWindowsBashPath = '../bin/bash';

/**
 * The variable that names a `node_modules` directory holding the Node packages a check runs on
 * (`typescript`, `jest`, `ts-jest`, the `@types` packages and Prism), for a run with no
 * `node_modules` beside stainlex: the action on a CI runner, whose workflow installs them there (M6
 * task 596). It is searched before stainlex's own installation. Name unconfirmed.
 */
export const toolchainModulesVariable = 'STAINLEX_TOOLCHAIN_NODE_MODULES';
