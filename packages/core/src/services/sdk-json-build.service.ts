import type { ISdkJsonSnippetSource, SdkJsonService } from '@stainlex/sdk-json';
import type { ISdkModel } from '@stainlex/sdk-model';
import {
  ArtefactKind,
  createHttpSnippetService,
  type ISdkJson,
  isSdkTargetWriter,
  type ITargetWriter,
  TargetConfigurationException,
} from '@stainlex/writer-kit';

import type { IRecordedSnippetSource } from '../interfaces/i-recorded-snippet-source.js';
import type { ISdkJsonBuildRequest } from '../interfaces/i-sdk-json-build-request.js';
import { toOmittedSnippetDiagnostics } from './omitted-snippet-diagnostics.function.js';
import { RecordingHttpSnippetRenderer } from './recording-http-snippet-renderer.service.js';
import { RecordingSnippetRenderer } from './recording-snippet-renderer.service.js';

/**
 * Builds SDKJSON once per build for the writers that read it (F31, F45, D172, M8 task 720).
 *
 * @remarks
 * - **When.** Only when a selected writer's `isSdkJsonNeeded(model)` is true: the TypeScript writer
 *   with `mcp_server` (M9's docs index), M20's docs target. Any other build builds none, so its cost
 *   and its output are unchanged.
 * - **What from.** The snippet source (`ITargetModules.snippetSources`) of every target the config
 *   enables, in registry order, and the README each of their writers' artefacts write, from the model
 *   that target writes, keyed by snippet language. The configured targets, not the ones `--target`
 *   selects, so `build --target typescript` carries Python and Go, and `build --target docs` every
 *   SDK language (P3). Only core holds every target's snippet renderer, so the builder runs here,
 *   never in a target (R56).
 *   A target that cannot write its model is left out, so its refusal stops no other target's build.
 * - **What it lacks.** The code samples a language has none of are reported here, once a build that
 *   writes the docs site or the OpenAPI samples (R-N, `toOmittedSnippetDiagnostics`).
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
   * @param request - the model, the selected and the configured targets, and each target's model.
   * @returns the SDKJSON, or `null` when no selected writer needs it.
   */
  buildIfNeeded(request: ISdkJsonBuildRequest): ISdkJson | null {
    const { model, selectedTargets } = request;
    if (!selectedTargets.some(({ writer }) => writer.isSdkJsonNeeded(model))) {
      return null;
    }
    const writtenTargets = request.configuredTargets.filter(({ writer }) =>
      this.isWritten(writer, request.resolveTargetModel(writer.target)),
    );
    const written = writtenTargets.map(({ writer }) => writer.target);
    const sources = this.snippetSources
      .filter(({ languageProfile }) => written.includes(languageProfile.target))
      .map((source) => ({
        ...source,
        codeSnippetService: new RecordingSnippetRenderer(source.codeSnippetService),
        targetModel: request.resolveTargetModel(source.languageProfile.target),
      }));
    const httpRenderer = new RecordingHttpSnippetRenderer(createHttpSnippetService());
    const sdkJson = this.sdkJsonService.build(
      model,
      sources,
      this.collectReadmes({ ...request, configuredTargets: writtenTargets }),
      httpRenderer,
    );
    // Only the docs site and the OpenAPI target show samples to readers; the MCP docs index is no such place.
    const isSampleShown = selectedTargets.some(
      ({ writer }) => !isSdkTargetWriter(writer) && writer.isSdkJsonNeeded(model),
    );
    if (isSampleShown) {
      this.reportOmittedSnippets(request, sources, httpRenderer);
    }
    return sdkJson;
  }

  /**
   * Reports the code samples each language has none of.
   *
   * @param request - the build, whose collector takes the findings.
   * @param sources - the snippet sources SDKJSON was built from, which recorded what they left out.
   * @param httpRenderer - the same for curl and PowerShell.
   */
  private reportOmittedSnippets(
    { collector }: ISdkJsonBuildRequest,
    sources: readonly IRecordedSnippetSource[],
    httpRenderer: RecordingHttpSnippetRenderer,
  ): void {
    const findings = [
      ...sources.flatMap(({ codeSnippetService, languageProfile: { target } }) =>
        toOmittedSnippetDiagnostics(target, target, codeSnippetService.log),
      ),
      ...toOmittedSnippetDiagnostics('curl', null, httpRenderer.curlLog),
      ...toOmittedSnippetDiagnostics('PowerShell', null, httpRenderer.powerShellLog),
    ];
    findings.forEach((finding) => collector.add(finding));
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
   * Whether a target can write its model. One that cannot has no SDK to describe, and its refusal is
   * reported by its own build, never by another target's.
   */
  private isWritten(writer: ITargetWriter, model: ISdkModel): boolean {
    try {
      return writer.inspect(model).shapes.length === 0;
    } catch (error) {
      if (error instanceof TargetConfigurationException) {
        return false;
      }
      throw error;
    }
  }

  /**
   * Builds the README of every configured SDK target that writes one, from the model that target
   * writes, keyed by its snippet language.
   */
  private collectReadmes(request: ISdkJsonBuildRequest): Record<string, string> {
    const readmes: Record<string, string> = {};
    for (const { writer, artefactsModule } of request.configuredTargets) {
      if (artefactsModule === null || !isSdkTargetWriter(writer)) {
        continue;
      }
      const { snippetLanguage, artefactSupport } = writer.languageProfile;
      if (
        snippetLanguage !== null &&
        artefactSupport.writtenArtefacts.includes(ArtefactKind.readme)
      ) {
        const targetModel = request.resolveTargetModel(writer.target);
        readmes[snippetLanguage] = artefactsModule.readmeFileService.build(targetModel).content;
      }
    }
    return readmes;
  }
}
