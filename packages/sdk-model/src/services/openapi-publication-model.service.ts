import type { IOpenApiConfig, IOpenApiTargetConfig, IStainlessConfig } from '@stainlex/config';
import type { ISpecDocument } from '@stainlex/openapi';

import type { IOpenApiCodeSampleModel } from '../interfaces/i-openapi-code-sample-model.js';
import type { IOpenApiPublicationModel } from '../interfaces/i-openapi-publication-model.js';
import type { IOpenApiPublishedFileModel } from '../interfaces/i-openapi-published-file-model.js';
import type { IOpenApiSourceDocumentModel } from '../interfaces/i-openapi-source-document-model.js';

/**
 * Builds what the OpenAPI target publishes, from `targets.openapi`, `openapi` and the input spec
 * (F32, F36; M20 task 1547).
 *
 * @remarks
 * Provider names are kept as written: which spec field each stands for is the code sample writer's to
 * decide. A provider map with every value `false` gives no provider, so nothing is written for it.
 */
export class OpenApiPublicationModelService {
  /**
   * Builds the publication model.
   *
   * @param config - the validated config.
   * @param spec - the loaded spec, whose source files give the unchanged input.
   * @returns the model, or `null` when `targets.openapi` is absent or skipped.
   */
  buildPublication(
    config: IStainlessConfig,
    spec: Pick<ISpecDocument, 'sourceFiles'>,
  ): IOpenApiPublicationModel | null {
    const openapiTarget = config.targets?.openapi;
    if (openapiTarget === undefined || openapiTarget.skip === true) {
      return null;
    }
    return {
      sourceDocument: this.readSourceDocument(spec),
      files: this.listFiles(openapiTarget),
      hasTransforms: (config.openapi?.transforms ?? []).length > 0,
      codeSamples: this.buildCodeSamples(config.openapi),
    };
  }

  private readSourceDocument(
    spec: Pick<ISpecDocument, 'sourceFiles'>,
  ): IOpenApiSourceDocumentModel | null {
    const [sourceFile, ...otherFiles] = spec.sourceFiles;
    if (sourceFile === undefined || otherFiles.length > 0) {
      return null;
    }
    // `ignoreBOM` keeps a byte-order mark in the text: the file is written unchanged (F32).
    const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
    return { path: sourceFile.path, text: decoder.decode(sourceFile.rawBytes) };
  }

  private listFiles(openapiTarget: IOpenApiTargetConfig): IOpenApiPublishedFileModel[] {
    return Object.entries(openapiTarget.options?.files ?? {}).map(([fileName, file]) => ({
      fileName,
      hasTransforms: file.with?.includes('transforms') ?? false,
      hasCodeSamples: file.with?.includes('code-samples') ?? false,
    }));
  }

  private buildCodeSamples(openapi: IOpenApiConfig | undefined): IOpenApiCodeSampleModel | null {
    const codeSamples = openapi?.code_samples;
    if (codeSamples === undefined) {
      return null;
    }
    const providers =
      typeof codeSamples === 'string'
        ? [codeSamples]
        : Object.keys(codeSamples).filter((provider) => codeSamples[provider] === true);
    const languages = Object.entries(openapi?.code_sample_languages ?? {}).map(
      ([language, isEnabled]) => ({ language, isEnabled }),
    );
    return { providers, languages };
  }
}
