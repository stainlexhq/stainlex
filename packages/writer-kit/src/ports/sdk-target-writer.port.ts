import type { ISdkModel } from '@stainlex/sdk-model';

import type { ICheckConfigContext } from '../interfaces/i-check-config-context.js';
import type { IOutputFile } from '../interfaces/i-output-file.js';
import type { IToolCommand } from '../interfaces/i-tool-command.js';
import type { ILanguageProfile } from './language-profile.port.js';
import type { ITargetWriter } from './target-writer.port.js';

/**
 * The writer of a language SDK (TypeScript, Python, Go): the base target writer plus the language
 * members that core's README, `api.md`, reserved-name and README-check paths read.
 *
 * @remarks
 * A target with no language profile, such as M20's docs site or OpenAPI document, implements only
 * `ITargetWriter`; core narrows with `isSdkTargetWriter` before it reads any member here (M8 task
 * 734, M20 S0). The snippet-check members (M8 task 717, M20 S6) sit beside `readmeCheckCommand`.
 */
export interface ISdkTargetWriter extends ITargetWriter {
  /**
   * The target's naming, literal and layout rules, which the README and `api.md` read so they
   * match what this writer writes.
   */
  readonly languageProfile: ILanguageProfile;
  /**
   * The type names this writer's output names unqualified inside the members of the types it
   * declares, for example TypeScript's `Array<T>` and `Record<string, T>`.
   *
   * @remarks
   * Nested type naming (F7) never gives a nested type one of these names, because inside its
   * namespace it would hide the global. Core takes the sorted union of the generated writers' names
   * (D46, D52). A declared model keeps its name: the writer qualifies the global instead.
   */
  readonly reservedTypeNames: readonly string[];
  /**
   * The command that type-checks the README's code blocks against the SDK, run from the check-only
   * config directory over the units core writes to `readmeUnitDirectory`; `null` when the target's
   * README is not checked (F34 Gate TS-6, OD-61).
   *
   * @remarks
   * Its `command` is resolved as a check command's is, and the check-only configs it reads come
   * from `buildCheckConfigFiles`.
   */
  readonly readmeCheckCommand: IToolCommand | null;
  /**
   * Builds the configs the target's check commands run with, held outside the SDK's tree, so the
   * checks find their toolchain in stainlex's installation rather than above the SDK (ruling G42).
   *
   * @param model - the SDK model.
   * @param context - the SDK directory, the directory these configs go in, and the toolchain.
   * @returns the configs, with paths relative to `context.configDirectory`; none when the target's
   *   checks run inside its own output.
   */
  buildCheckConfigFiles(model: ISdkModel, context: ICheckConfigContext): readonly IOutputFile[];
  /**
   * The command that type-checks the SDK's generated snippets (F36), run from the check-only config
   * directory over the units `buildSnippetCheckFiles` writes under `snippetUnitDirectory`; `null`
   * when the target's snippets are not checked.
   *
   * @remarks
   * Resolved as a check command is. It mirrors `readmeCheckCommand`, and M20's docs target reads it
   * to check every language's snippets (M8 task 717, M20 S6).
   */
  readonly snippetCheckCommand: IToolCommand | null;
  /**
   * Builds the compile units of every generated snippet, and the configs that compile them against
   * the SDK, to be written to the check-only config directory (M8 task 717).
   *
   * @param model - the SDK model.
   * @param context - the SDK directory, the directory these files go in, and the toolchain.
   * @returns the units under `snippetUnitDirectory` and the configs, with paths relative to
   *   `context.configDirectory`; none when the target writes no snippet.
   */
  buildSnippetCheckFiles(model: ISdkModel, context: ICheckConfigContext): readonly IOutputFile[];
}
