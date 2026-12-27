import { DiagnosticSeverity, type IDiagnostic } from '@stainlex/diagnostics';
import type { ISdkJsonSnippetSource, SdkJsonService } from '@stainlex/sdk-json';
import type { ISdkModel } from '@stainlex/sdk-model';
import {
  ArtefactKind,
  createHttpSnippetService,
  type ISdkJson,
  isSdkTargetWriter,
  type ITargetInspection,
  type ITargetWriter,
  TargetConfigurationException,
} from '@stainlex/writer-kit';

import {
  toLanguageLeftOutMessage,
  toMembersLeftOutMessage,
} from '../constants/docs-left-out.constant.js';
import type { IRecordedSnippetSource } from '../interfaces/i-recorded-snippet-source.js';
import type { ISdkJsonBuildRequest } from '../interfaces/i-sdk-json-build-request.js';
import type { IWriterArtefacts } from '../interfaces/i-writer-artefacts.js';
import { toOmittedSnippetDiagnostics } from './omitted-snippet-diagnostics.function.js';
import { RecordingHttpSnippetRenderer } from './recording-http-snippet-renderer.service.js';
import { RecordingSnippetRenderer } from './recording-snippet-renderer.service.js';
import type { UnsupportedSkipService } from './unsupported-skip.service.js';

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
 *   A method or model a target cannot write yet is left out of that language alone, with one Warning per language
 *   (R80); a target that cannot write its client or package is left out, so its refusal stops no other target's build.
 * - **What it lacks.** The code samples a language has none of are reported here, once a build that
 *   writes the docs site or the OpenAPI samples (R-N, `toOmittedSnippetDiagnostics`). A method the language
 *   leaves out (R80) has no sample to write, so it is not reported a second time.
 * - **Who gets it.** A writer that needs it gets it in `ITargetWriterContext.sdkJson`; every other
 *   writer gets `null`.
 */
export class SdkJsonBuildService {
  /**
   * @param sdkJsonService - builds the document.
   * @param snippetSources - every registered target's snippet source, in registry order.
   * @param unsupportedSkipService - leaves what a target cannot write yet out of its model.
   */
  constructor(
    private readonly sdkJsonService: SdkJsonService,
    private readonly snippetSources: readonly ISdkJsonSnippetSource[],
    private readonly unsupportedSkipService: UnsupportedSkipService,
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
    const targetModels = new Map<string, ISdkModel>();
    for (const { writer } of request.configuredTargets) {
      const targetModel = this.resolveWritableModel(writer, request);
      if (targetModel !== null) {
        targetModels.set(writer.target, targetModel);
      }
    }
    const sources = this.snippetSources.flatMap((source) => {
      const targetModel = targetModels.get(source.languageProfile.target);
      const codeSnippetService = new RecordingSnippetRenderer(source.codeSnippetService);
      return targetModel === undefined ? [] : [{ ...source, codeSnippetService, targetModel }];
    });
    const httpRenderer = new RecordingHttpSnippetRenderer(createHttpSnippetService());
    const sdkJson = this.sdkJsonService.build(
      model,
      sources,
      this.collectReadmes(request.configuredTargets, targetModels),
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
   * Resolves the model of a target that SDKJSON describes: the one it writes, without the methods and models it cannot
   * write yet, so one of them does not take the whole language with it (R80).
   *
   * @returns the model; `null` for a target that cannot write its client or package either, or whose config contradicts
   *   itself. It has no SDK to describe.
   */
  private resolveWritableModel(
    writer: ITargetWriter,
    request: ISdkJsonBuildRequest,
  ): ISdkModel | null {
    const report = (message: string): void => {
      if (
        this.snippetSources.some(({ languageProfile }) => languageProfile.target === writer.target)
      ) {
        request.collector.add(toLeftOutDiagnostic(writer.target, message));
      }
    };
    const targetModel = request.resolveTargetModel(writer.target);
    const inspection = inspectConfigured(writer, targetModel, report);
    if (inspection === null || inspection.shapes.length === 0) {
      return inspection === null ? null : targetModel;
    }
    const outcome = this.unsupportedSkipService.skipUnsupported(writer, targetModel, inspection);
    if (outcome.inspection.shapes.length > 0) {
      report(toLanguageLeftOutMessage(writer.target, outcome.inspection.shapes));
      return null;
    }
    report(toMembersLeftOutMessage(writer.target, outcome.skippedMembers));
    return outcome.writtenModel;
  }

  /**
   * Builds the README of every configured SDK target that writes one, from the model that target
   * writes, keyed by its snippet language.
   */
  private collectReadmes(
    configuredTargets: readonly IWriterArtefacts[],
    targetModels: ReadonlyMap<string, ISdkModel>,
  ): Record<string, string> {
    const readmes: Record<string, string> = {};
    for (const { writer, artefactsModule } of configuredTargets) {
      const targetModel = targetModels.get(writer.target);
      if (targetModel === undefined || artefactsModule === null || !isSdkTargetWriter(writer)) {
        continue;
      }
      const { snippetLanguage, artefactSupport } = writer.languageProfile;
      if (
        snippetLanguage !== null &&
        artefactSupport.writtenArtefacts.includes(ArtefactKind.readme)
      ) {
        readmes[snippetLanguage] = artefactsModule.readmeFileService.build(targetModel).content;
      }
    }
    return readmes;
  }
}

/** Inspects a target's model; `null`, with a report, when its config contradicts itself. */
function inspectConfigured(
  writer: ITargetWriter,
  model: ISdkModel,
  report: (message: string) => void,
): ITargetInspection | null {
  try {
    return writer.inspect(model);
  } catch (error) {
    if (!(error instanceof TargetConfigurationException)) {
      throw error;
    }
    report(`The docs have no ${writer.target} pages or samples: ${error.message}`);
    return null;
  }
}

/** Describes what a language of the docs lacks as its `Unsupported/Skipped` Warning. */
function toLeftOutDiagnostic(target: string, message: string): IDiagnostic {
  return {
    code: 'Unsupported/Skipped',
    severity: DiagnosticSeverity.warning,
    message,
    location: { spec: null, config: null, surface: null },
    target,
    fix: null,
  };
}
