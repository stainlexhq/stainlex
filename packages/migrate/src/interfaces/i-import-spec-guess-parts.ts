import type { IBootstrapModule } from '@stainlex/bootstrap';
import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { SpecLoaderService } from '@stainlex/openapi';

/**
 * The collaborators of `ImportSpecGuessService`.
 */
export interface IImportSpecGuessParts {
  /** Loads the spec, with the import's transforms applied. */
  specLoaderService: SpecLoaderService;
  /** The bootstrap's guesses, as `init` makes them. */
  bootstrapModule: IBootstrapModule;
  /**
   * Whether a client option of this name can be written in every target the import enables: the
   * writers' `ILanguageProfile.isClientOptionNameFree`, combined by the composition root, so this
   * package stays target-agnostic.
   *
   * @param optionName - the option's snake_case name.
   * @param schemeNames - the names of every security scheme in the spec.
   * @returns `true` when the name is free.
   */
  isClientOptionNameFree(optionName: string, schemeNames: readonly string[]): boolean;
  /**
   * Whether a target can declare a model of a class name (`ISdkNameRules.isModelNameFree`).
   *
   * @param target - the target.
   * @param className - the model's PascalCase name.
   * @returns `true` when it can.
   */
  isModelNameFree(target: string, className: string): boolean;
  /**
   * Names the organization after the spec's title when the source names none
   * (`ImportTargetCompletionService.guessOrganizationName`).
   *
   * @param title - the spec's `info.title`.
   * @param collector - receives a Note when the title cannot be used as it is.
   * @returns the name.
   */
  guessOrganizationName(title: string, collector: DiagnosticCollector): string;
}
