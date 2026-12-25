import type { ISdkModel } from '@stainlex/sdk-model';
import type { ISdkJsonSnippetSource, SdkJsonService } from '@stainlex/sdk-json';
import {
  ArtefactKind,
  type ISdkJson,
  isSdkTargetWriter,
  type ITargetWriter,
} from '@stainlex/writer-kit';

import type { IWriterArtefacts } from '../interfaces/i-writer-artefacts.js';

/**
 * Builds SDKJSON once per build for the writers that read it (F31, F45, D172, M8 task 720).
 *
 * @remarks
 * - **When.** Only when a selected writer's `isSdkJsonNeeded(model)` is true: the TypeScript writer
 *   with `mcp_server` (M9's docs index), M20's docs target. Any other build builds none, so its cost
 *   and its output are unchanged.
 * - **What from.** Every configured target's snippet source (`ITargetModules.snippetSources`), in
 *   registry order, and the README each of their writers' artefacts write, keyed by snippet language.
 *   Only core holds every target's snippet renderer, so the builder runs here, never in a target
 *   (R56).
 * - **Who gets it.** A writer that needs it gets it in `ITargetWriterContext.sdkJson`; every other
 *   writer gets `null`.
 */
export class SdkJsonBuildService {
  /**
   * @param sdkJsonService - builds the document.
   * @param snippetSources - every registered target's snippet source, in registry order.
   */
  constructor(
    private readonly sdkJsonService: SdkJsonService,
    private readonly snippetSources: readonly ISdkJsonSnippetSource[],
  ) {}

  /**
   * Builds SDKJSON when a selected writer needs it.
   *
   * @param model - the SDK model.
   * @param selectedTargets - the targets this build writes, in registry order.
   * @param enabledTargets - the targets the config enables, whose snippets SDKJSON carries.
   * @returns the SDKJSON, or `null` when no selected writer needs it.
   */
  buildIfNeeded(
    model: ISdkModel,
    selectedTargets: readonly IWriterArtefacts[],
    enabledTargets: readonly string[],
  ): ISdkJson | null {
    if (!selectedTargets.some(({ writer }) => writer.isSdkJsonNeeded(model))) {
      return null;
    }
    const sources = this.snippetSources.filter(({ languageProfile }) =>
      enabledTargets.includes(languageProfile.target),
    );
    return this.sdkJsonService.build(model, sources, this.collectReadmes(model, selectedTargets));
  }

  /**
   * Gives a writer the SDKJSON it reads.
   *
   * @param writer - the writer about to write.
   * @param model - the model it writes.
   * @param sdkJson - this build's SDKJSON, or `null`.
   * @returns the SDKJSON when the writer needs it, else `null`.
   */
  resolveForWriter(
    writer: ITargetWriter,
    model: ISdkModel,
    sdkJson: ISdkJson | null,
  ): ISdkJson | null {
    return writer.isSdkJsonNeeded(model) ? sdkJson : null;
  }

  /**
   * Builds the README of every selected SDK target that writes one, keyed by its snippet language.
   */
  private collectReadmes(
    model: ISdkModel,
    selectedTargets: readonly IWriterArtefacts[],
  ): Record<string, string> {
    const readmes: Record<string, string> = {};
    for (const { writer, artefactsModule } of selectedTargets) {
      if (artefactsModule === null || !isSdkTargetWriter(writer)) {
        continue;
      }
      const { snippetLanguage, artefactSupport } = writer.languageProfile;
      if (
        snippetLanguage !== null &&
        artefactSupport.writtenArtefacts.includes(ArtefactKind.readme)
      ) {
        readmes[snippetLanguage] = artefactsModule.readmeFileService.build(model).content;
      }
    }
    return readmes;
  }
}
