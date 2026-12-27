import type { ISdkModel } from '@stainlex/sdk-model';
import type { IToolCommand } from '@stainlex/writer-kit';

/**
 * One README to type-check, block by block, against the SDK a target's checks run on.
 */
export interface IReadmeBlockCheckRequest {
  /** The target the README belongs to, named in each finding. */
  target: string;
  /** The SDK model: the client's class and variable names and the package name the units import. */
  model: ISdkModel;
  /** The README's text, exactly as the SDK ships it. */
  readmeContent: string;
  /** The target's check-only config directory, where the units are written and tsc runs. */
  workingDirectory: string;
  /** The target writer's README check command (`ISdkTargetWriter.readmeCheckCommand`). */
  command: IToolCommand;
}
