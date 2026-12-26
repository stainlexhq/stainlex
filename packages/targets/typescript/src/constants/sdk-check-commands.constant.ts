import { availableParallelism } from 'node:os';

import { type ITargetCheckCommand, TargetCheckStep, ToolchainKind } from '@stainlex/writer-kit';

import { resolveJestWorkerCount } from './jest-worker-count.constant.js';
import { typescriptCompilerCommand } from './typescript-target.constant.js';

/**
 * The commands that check a generated TypeScript SDK: tsc, then Jest.
 *
 * @remarks
 * Jest runs `min(4, max(CPUs - 1, 1))` workers (`resolveJestWorkerCount`): each ts-jest worker
 * type-checks the whole SDK, about 830 MB for Cloudflare's 3,400 methods, and Jest's default of one
 * worker per core but one took 11 GB on the benchmark. The cap lowers the count on machines with
 * 6 or more CPUs and never raises it above Jest's default on smaller ones; it changes nothing the
 * SDK ships.
 */
export const sdkCheckCommands: readonly ITargetCheckCommand[] = [
  {
    step: TargetCheckStep.lint,
    command: typescriptCompilerCommand,
    toolchain: ToolchainKind.nodePackage,
    args: ['--noEmit', '-p', 'tsconfig.json'],
  },
  {
    step: TargetCheckStep.test,
    command: 'jest/bin/jest.js',
    toolchain: ToolchainKind.nodePackage,
    args: ['--ci', `--maxWorkers=${resolveJestWorkerCount(availableParallelism())}`],
  },
];
