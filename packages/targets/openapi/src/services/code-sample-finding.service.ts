import type { IOpenApiPublicationModel, ISdkModel } from '@stainlex/sdk-model';
import { DiagnosticSeverity, type ITargetWarning } from '@stainlex/writer-kit';

import {
  codeSampleLanguagesKeyPath,
  codeSamplesKeyPath,
  publishedFilesKeyPath,
  samplesNotWrittenCode,
} from '../constants/code-sample-finding.constant.js';
import {
  httpLanguageGroup,
  resolveSampleLanguage,
} from '../constants/code-sample-language.constant.js';
import { codeSampleProvidersByName } from '../constants/code-sample-provider.constant.js';
import type { CodeSampleSettingsService } from './code-sample-settings.service.js';

/**
 * Finds the code sample settings that write nothing, so that none is ignored without a word (P1, F36).
 */
export class CodeSampleFindingService {
  /**
   * @param codeSampleSettingsService - says which languages the enabled targets have snippets in.
   */
  constructor(private readonly codeSampleSettingsService: CodeSampleSettingsService) {}

  /**
   * Lists the findings.
   *
   * @param model - the SDK model, which says which SDK targets the config enables.
   * @param publication - what the target publishes.
   * @returns a Note when every docs tool is off; a Warning for each unknown docs tool, for each
   *   language no enabled target writes, and for each file that asks for samples no docs tool is
   *   named for.
   */
  listFindings(model: ISdkModel, publication: IOpenApiPublicationModel): ITargetWarning[] {
    const { codeSamples, files } = publication;
    const providers = codeSamples?.providers ?? [];
    const findings: ITargetWarning[] = [];
    if (codeSamples !== null && providers.length === 0) {
      findings.push({
        ...this.toWarning(
          codeSamplesKeyPath,
          'openapi.code_samples turns every docs tool off, so no code samples are written',
        ),
        severity: DiagnosticSeverity.note,
      });
    }
    return [
      ...findings,
      ...this.listUnknownProviders(providers),
      ...this.listUnwrittenLanguages(model, publication),
      ...(codeSamples === null ? files.filter(({ hasCodeSamples }) => hasCodeSamples) : []).map(
        ({ fileName }) =>
          this.toWarning(
            publishedFilesKeyPath,
            `the file '${fileName}' asks for code-samples, but openapi.code_samples names no docs tool, so it has none`,
          ),
      ),
    ];
  }

  private listUnknownProviders(providers: readonly string[]): ITargetWarning[] {
    const knownNames = new Intl.ListFormat('en-GB').format(codeSampleProvidersByName.keys());
    return providers
      .filter((name) => !codeSampleProvidersByName.has(name))
      .map((name) =>
        this.toWarning(
          codeSamplesKeyPath,
          `openapi.code_samples names '${name}', which is none of ${knownNames}, so no samples are written for it`,
        ),
      );
  }

  private listUnwrittenLanguages(
    model: ISdkModel,
    { codeSamples }: IOpenApiPublicationModel,
  ): ITargetWarning[] {
    const writtenLanguages = [
      ...this.codeSampleSettingsService.listAvailableLanguages(model),
      httpLanguageGroup,
    ];
    return (codeSamples?.languages ?? [])
      .filter(
        ({ language, isEnabled }) =>
          isEnabled && !writtenLanguages.includes(resolveSampleLanguage(language).language),
      )
      .map(({ language }) =>
        this.toWarning(
          `${codeSampleLanguagesKeyPath}.${language}`,
          `openapi.code_sample_languages turns '${language}' on, but the config enables no SDK target that writes samples in it`,
        ),
      );
  }

  private toWarning(configKeyPath: string, description: string): ITargetWarning {
    return { code: samplesNotWrittenCode, specPointer: null, configKeyPath, description };
  }
}
