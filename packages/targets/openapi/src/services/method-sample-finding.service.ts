import {
  type IJsonObject,
  type IMethodModel,
  type IOpenApiPublicationModel,
  type IOpenApiPublishedFileModel,
  isJsonObject,
  type ISdkModel,
} from '@stainlex/sdk-model';
import { DiagnosticSeverity, findHandWrittenCode, type ITargetWarning } from '@stainlex/writer-kit';
import { Document, isMap } from 'yaml';

import {
  codeSamplesKeyPath,
  publishedFilesKeyPath,
  samplesNotWrittenCode,
} from '../constants/code-sample-finding.constant.js';
import { CodeSampleProvider } from '../enums/code-sample-provider.enum.js';
import type { ICodeSample } from '../interfaces/i-code-sample.js';
import type { IFileSampleContext } from '../interfaces/i-file-sample-context.js';
import type { IMethodOperation } from '../interfaces/i-method-operation.js';
import type { ISampleOmissionCounts } from '../interfaces/i-sample-omission-counts.js';
import type { CodeSampleFieldService } from './code-sample-field.service.js';
import type { CodeSampleSettingsService } from './code-sample-settings.service.js';

/**
 * Counts the methods whose SDK samples are left out, in one finding per cause and file, so that none
 * is missing without a word (P1, F36).
 */
export class MethodSampleFindingService {
  /**
   * @param codeSampleSettingsService - says which methods have samples, and in which languages.
   * @param codeSampleFieldService - reads the samples an operation already has.
   */
  constructor(
    private readonly codeSampleSettingsService: CodeSampleSettingsService,
    private readonly codeSampleFieldService: CodeSampleFieldService,
  ) {}

  /**
   * Lists the findings.
   *
   * @param model - the SDK model, whose methods have the samples.
   * @param publication - what the target publishes.
   * @param files - the files it is published as.
   * @returns a Note for the methods that skip this target, for those whose operation a file without
   *   the transforms lacks, and for the operations whose hand-written sample stands in the SDK's
   *   place; a Warning for the operations whose sample field cannot be added to.
   */
  listFindings(
    model: ISdkModel,
    publication: IOpenApiPublicationModel,
    files: readonly IOpenApiPublishedFileModel[],
  ): ITargetWarning[] {
    const settingsService = this.codeSampleSettingsService;
    const providers = settingsService.listProviders(publication);
    const sampledFiles = files.filter(({ hasCodeSamples }) => hasCodeSamples);
    if (providers.length === 0 || sampledFiles.length === 0) {
      return [];
    }
    const languages = settingsService.listEnabledLanguages(
      publication,
      settingsService.listAvailableLanguages(model),
    );
    const allMethods = settingsService
      .listMethods(model)
      .filter(({ method }) => settingsService.listMethodLanguages(method, languages).length > 0);
    const methods = allMethods.filter(({ method }) => !settingsService.isMethodSkipped(method));
    const context: IFileSampleContext = { publication, providers, languages, methods };
    const skippedCount = allMethods.length - methods.length;
    return [
      ...(skippedCount === 0
        ? []
        : [
            this.toNote(
              codeSamplesKeyPath,
              `no code samples are written for ${this.toCountText(skippedCount, 'method')}, because skip or only leaves out openapi`,
            ),
          ]),
      ...sampledFiles.flatMap((file) => this.listFileFindings(context, file)),
    ];
  }

  private listFileFindings(
    context: IFileSampleContext,
    file: IOpenApiPublishedFileModel,
  ): ITargetWarning[] {
    const { lackingMethods, replacedOperations, blockedOperations } = this.countOmissions(
      context,
      file,
    );
    const findings: ITargetWarning[] = [];
    if (lackingMethods > 0) {
      findings.push(
        this.toNote(
          publishedFilesKeyPath,
          `'${file.fileName}' has no code samples for ${this.toCountText(lackingMethods, 'method')}, because it is the spec before openapi.transforms, which add or move their operations; a file listed with [code-samples, transforms] has them`,
        ),
      );
    }
    if (replacedOperations > 0) {
      findings.push(
        this.toNote(
          codeSamplesKeyPath,
          `'${file.fileName}' keeps the hand-written samples of ${this.toCountText(replacedOperations, 'operation')} in place of the SDK samples in the same language`,
        ),
      );
    }
    if (blockedOperations > 0) {
      findings.push({
        ...this.toNote(
          codeSamplesKeyPath,
          `'${file.fileName}' lacks code samples on ${this.toCountText(blockedOperations, 'operation')}, because the spec's own sample field there is not the list or mapping the docs tool reads`,
        ),
        severity: DiagnosticSeverity.warning,
      });
    }
    return findings;
  }

  private countOmissions(
    context: IFileSampleContext,
    { hasTransforms }: IOpenApiPublishedFileModel,
  ): ISampleOmissionCounts {
    const { publication, methods } = context;
    const isTransformed = hasTransforms && publication.hasTransforms;
    const { paths } = isTransformed
      ? publication.transformedDocument
      : publication.untransformedDocument;
    const operations = methods.map(({ method }): IMethodOperation => {
      const pathItem = isJsonObject(paths) ? paths[method.path] : undefined;
      return {
        method,
        operation: isJsonObject(pathItem) ? pathItem[method.httpMethod] : undefined,
      };
    });
    const written = operations.flatMap(({ method, operation }) =>
      isJsonObject(operation)
        ? [{ method, lists: this.listWrittenSamples(context, operation) }]
        : [],
    );
    return {
      lackingMethods: operations.length - written.length,
      replacedOperations: this.countOperations(
        written.filter(({ method, lists }) =>
          lists.some((list) => this.hasReplacedSample(context, method, list ?? [])),
        ),
      ),
      blockedOperations: this.countOperations(written.filter(({ lists }) => lists.includes(null))),
    };
  }

  /** Counts the operations several methods call, each once. */
  private countOperations(callers: ReadonlyArray<Pick<IMethodOperation, 'method'>>): number {
    return new Set(callers.map(({ method: { httpMethod, path } }) => `${httpMethod} ${path}`)).size;
  }

  /** The samples an operation has in each docs tool's field; `null` for a field of another shape. */
  private listWrittenSamples(
    { providers }: IFileSampleContext,
    operation: IJsonObject,
  ): ReadonlyArray<readonly ICodeSample[] | null> {
    if (!this.codeSampleFieldService.hasSampleField(operation)) {
      return [];
    }
    const { contents } = new Document(operation);
    return providers.map((provider) => {
      const written = isMap(contents)
        ? this.codeSampleFieldService.listWrittenSamples(contents, provider)
        : [];
      // A hand-written snippet is the SDK sample itself (F36), so nothing gives way to it.
      return provider === CodeSampleProvider.stainless && written !== null ? [] : written;
    });
  }

  /** Whether a hand-written sample stands where the method's own, another text, would go. */
  private hasReplacedSample(
    { languages }: IFileSampleContext,
    method: IMethodModel,
    written: readonly ICodeSample[],
  ): boolean {
    return this.codeSampleSettingsService
      .listMethodLanguages(method, languages)
      .some((language) => {
        const samples = written.filter((sample) => sample.language === language);
        const snippet = findHandWrittenCode(method.snippets, language);
        return samples.length > 0 && !samples.some(({ source }) => source === snippet);
      });
  }

  private toCountText(count: number, noun: string): string {
    return count === 1 ? `1 ${noun}` : `${String(count)} ${noun}s`;
  }

  private toNote(configKeyPath: string, description: string): ITargetWarning {
    return {
      code: samplesNotWrittenCode,
      severity: DiagnosticSeverity.note,
      specPointer: null,
      configKeyPath,
      description,
    };
  }
}
