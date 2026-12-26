import {
  checkConfigDirectoryToken,
  checkedSdkPathToken,
  type ITargetCheckCommand,
  type IToolEnvironmentVariable,
  TargetCheckStep,
  ToolchainKind,
} from '@stainlex/writer-kit';

import { checkWorkspaceFileName } from './cli-check-workspace.constant.js';

/**
 * `GOWORK` names the check-only workspace, which holds the CLI and the Go SDK beside it. `-mod=readonly`
 * makes Go fail rather than edit a `go.mod` or a `go.sum`: Go refuses `-mod=mod` with a workspace.
 */
const checkEnvironment: readonly IToolEnvironmentVariable[] = [
  { name: 'GOWORK', value: `${checkConfigDirectoryToken}/${checkWorkspaceFileName}` },
  { name: 'GOFLAGS', value: '-mod=readonly' },
];

/** One `go` command over every package of the CLI. */
const toCheckCommand = (step: TargetCheckStep, subcommand: string): ITargetCheckCommand => ({
  step,
  command: 'go',
  toolchain: ToolchainKind.go,
  args: ['-C', checkedSdkPathToken, subcommand, './...'],
  env: checkEnvironment,
});

/**
 * The CLI writer's check commands, in the order they run (M10 task 815; design §4.4): the Go target's. `go test`
 * runs the generated tests against the mock server the check starts. The module cache is the user's.
 */
export const cliCheckCommands: readonly ITargetCheckCommand[] = [
  toCheckCommand(TargetCheckStep.lint, 'build'),
  toCheckCommand(TargetCheckStep.lint, 'vet'),
  toCheckCommand(TargetCheckStep.test, 'test'),
];
