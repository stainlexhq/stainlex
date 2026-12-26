import type { IParityWriterCheck } from '@stainlex/migrate';
import type { ISdkModel } from '@stainlex/sdk-model';
import type { IScratchConfigBuilder, IScratchFile } from '@stainlex/surface';
import { isSdkTargetWriter, TargetCheckStep } from '@stainlex/writer-kit';

import type { IWriterCheckWiring } from './interfaces/i-writer-check-wiring.js';
import { listSdkCheckCommands } from './services/list-sdk-check-commands.function.js';
import { refuseDependencyOutputPath } from './services/refuse-dependency-output-path.function.js';

/**
 * Builds the check-only config files of a target's writer for one model, written where the baseline
 * check says: the writer's own configs, which name stainlex's installed toolchain by absolute path.
 * `diff`'s baseline compile check and `adopt`'s parity check 1 both use it.
 *
 * @param wiring - the registered writers and the check runner that finds installed packages.
 * @param target - the target.
 * @param model - the SDK model the checked tree was written from: the new SDK's, or, for `diff`'s
 *   run over the base build's own tree, the base model.
 * @returns the builder, or `null` when the target has no writer or its writer has no language
 *   profile (`isSdkTargetWriter`), so no check-only configs.
 */
export function createConfigBuilder(
  wiring: IWriterCheckWiring,
  target: string,
  model: ISdkModel,
): IScratchConfigBuilder | null {
  const writer = wiring.writers.find((candidate) => candidate.target === target);
  if (writer === undefined || !isSdkTargetWriter(writer)) {
    return null;
  }
  return (sdkPath, configDirectory): readonly IScratchFile[] =>
    writer
      .buildCheckConfigFiles(model, {
        sdkPath,
        configDirectory,
        resolvePackageDirectory: (packageName) =>
          wiring.checkCommandRunnerService.resolveInstalledPath(target, packageName),
        resolveDependencyOutputPath: refuseDependencyOutputPath,
      })
      .map(({ path, content }) => ({ path, bytes: Buffer.from(content, 'utf8') }));
}

/**
 * Builds the writer check `adopt`'s parity check 1 compiles G0's tests against T1 with, for a
 * target with no parity suite (TypeScript, task 633): the writer's lint step and its check-only
 * configs for the SDK model T1 was written from, as `diff`'s baseline compile check gets them.
 *
 * @param wiring - the registered writers and the check runner.
 * @param target - T1's target.
 * @param model - the SDK model T1 was written from.
 * @returns the check, or `null` when the target has no writer.
 */
export function createWriterCheck(
  wiring: IWriterCheckWiring,
  target: string,
  model: ISdkModel,
): IParityWriterCheck | null {
  const writer = wiring.writers.find((candidate) => candidate.target === target);
  const buildConfigFiles = createConfigBuilder(wiring, target, model);
  if (writer === undefined || buildConfigFiles === null) {
    return null;
  }
  return {
    checkCommands: listSdkCheckCommands(writer, model, TargetCheckStep.lint),
    buildConfigFiles,
  };
}
