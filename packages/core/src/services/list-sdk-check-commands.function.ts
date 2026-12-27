import type { ISdkModel } from '@stainlex/sdk-model';
import type { ITargetCheckCommand, ITargetWriter, TargetCheckStep } from '@stainlex/writer-kit';

/**
 * Lists the commands of one step that check the SDK itself, without those of a package beside it
 * (`ITargetCheckCommand.workspace`), which `CheckWorkspaceService` runs.
 *
 * @param writer - the target's writer.
 * @param model - the SDK model the output was written from.
 * @param step - the step.
 * @returns the commands, in the writer's order.
 */
export function listSdkCheckCommands(
  writer: ITargetWriter,
  model: ISdkModel,
  step: TargetCheckStep,
): readonly ITargetCheckCommand[] {
  return writer
    .resolveCheckCommands(model)
    .filter((command) => command.step === step && command.workspace === undefined);
}
