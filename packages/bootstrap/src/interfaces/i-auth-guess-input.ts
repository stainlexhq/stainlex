import type { DiagnosticCollector } from '@stainlex/diagnostics';
import type { IPointerPositionIndex } from '@stainlex/openapi';

/**
 * What the auth guess needs besides the spec.
 */
export interface IAuthGuessInput {
  /** The `--org` value, or `null` to derive `<ORG>` from `info.title`. */
  org: string | null;
  /** Receives one `Init/RelativeServerUrl` Note per server whose URL is relative. */
  collector: DiagnosticCollector;
  /** The loader's positions, so each Note carries the spec location of its server. */
  positions: IPointerPositionIndex;
  /** The enabled targets, by name (`typescript`), each of which gets its newest edition. */
  targets: readonly string[];
  /**
   * Whether a client option of this name can be written in every enabled target (the writers'
   * `ILanguageProfile.isClientOptionNameFree`, combined by the caller, so bootstrap stays
   * target-agnostic). A name it rejects is treated as taken.
   *
   * @param optionName - the option's snake_case name.
   * @param schemeNames - the names of every security scheme in the spec.
   * @returns `true` when the name is free.
   */
  isClientOptionNameFree(optionName: string, schemeNames: readonly string[]): boolean;
}
