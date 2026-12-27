import type { IBootstrapModule } from '@stainlex/bootstrap';
import type { IConfigModule } from '@stainlex/config';
import type { SpecLoaderService, TransformTargetService } from '@stainlex/openapi';
import type { GitRepositoryService } from '@stainlex/repo';
import type { YamlSourceService } from '@stainlex/source-positions';

import type { ISdkNameRules } from './i-sdk-name-rules.js';
import type { IUndoShell } from '../ports/undo-shell.port.js';

/**
 * What the composition root hands `createImportPipelineService` (M19 design §4.2): the config
 * module, the git service, the readers, and the bootstrap's guesses with the writers' option-name
 * rule.
 */
export interface IImportPipelineWiringParts {
  /** The key-ownership registry the annotation engine checks its config targets against. */
  configModule: IConfigModule;
  /** Runs the working-tree guard, `git mv`, `git rm`, `git grep` and `git ls-files`. */
  gitRepositoryService: GitRepositoryService;
  /** Parses the files the importers read, and their planned config. */
  yamlSourceService: YamlSourceService;
  /** Loads a foreign source's spec, with its transforms. */
  specLoaderService: SpecLoaderService;
  /** Resolves the nodes a translated overlay names. */
  transformTargetService: TransformTargetService;
  /** The guesses and the emitter `init` uses, so an import fills its gaps exactly as `init` would. */
  bootstrapModule: IBootstrapModule;
  /** Writes the undo for the user's shell. */
  undoShell: IUndoShell;
  /**
   * Whether a client option of this name can be written in every enabled target: the writers'
   * `ILanguageProfile.isClientOptionNameFree`, combined by the composition root, so this package
   * stays target-agnostic.
   *
   * @param optionName - the option's snake_case name.
   * @param schemeNames - the names of every security scheme in the spec.
   * @returns `true` when the name is free.
   */
  isClientOptionNameFree(optionName: string, schemeNames: readonly string[]): boolean;
  /** Which guessed organization and package names the writers accept. */
  sdkNameRules: ISdkNameRules;
}
