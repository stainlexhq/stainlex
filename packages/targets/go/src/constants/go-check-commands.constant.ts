import {
  type ITargetCheckCommand,
  type IToolEnvironmentVariable,
  TargetCheckStep,
  ToolchainKind,
} from '@stainlex/writer-kit';

/**
 * `GOFLAGS=-mod=readonly`: a check resolves no module the written `go.sum` does not already hold,
 * so a check never edits the SDK's `go.mod` or `go.sum` (F23; H-19 (a)).
 */
export const goReadonlyModulesVariable: IToolEnvironmentVariable = {
  name: 'GOFLAGS',
  value: '-mod=readonly',
};

/**
 * Builds one `go` command over every package of the SDK.
 *
 * @param step - the step it performs.
 * @param subcommand - the `go` subcommand.
 * @returns the check command.
 */
function buildGoCheckCommand(step: TargetCheckStep, subcommand: string): ITargetCheckCommand {
  return {
    step,
    command: 'go',
    toolchain: ToolchainKind.go,
    args: [subcommand, './...'],
    env: [goReadonlyModulesVariable],
  };
}

/**
 * The Go writer's check commands, in the order they run (F23, F35; M18 task 1351; H-19 (a)):
 * `go build` then `go vet` (the lint step), then `go test` (the test step), which the build runs
 * against the shipped mock server with `TEST_API_BASE_URL` set to it. The module cache is the
 * user's.
 */
export const goCheckCommands: readonly ITargetCheckCommand[] = [
  buildGoCheckCommand(TargetCheckStep.lint, 'build'),
  buildGoCheckCommand(TargetCheckStep.lint, 'vet'),
  buildGoCheckCommand(TargetCheckStep.test, 'test'),
];
