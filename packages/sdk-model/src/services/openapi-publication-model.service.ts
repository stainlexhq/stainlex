import type { IOpenApiConfig, IOpenApiTargetConfig, IStainlessConfig } from '@stainlex/config';
import type { ISpecDocument } from '@stainlex/openapi';

import type { IOpenApiCodeSampleModel } from '../interfaces/i-openapi-code-sample-model.js';
import type { IOpenApiExactNumberModel } from '../interfaces/i-openapi-exact-number-model.js';
import type { IOpenApiPublicationModel } from '../interfaces/i-openapi-publication-model.js';
import type { IOpenApiPublishedFileModel } from '../interfaces/i-openapi-published-file-model.js';
import type { IOpenApiSourceDocumentModel } from '../interfaces/i-openapi-source-document-model.js';

/** What the publication model reads of the loaded spec. */
type PublishedSpec = Pick<
  ISpecDocument,
  'sourceFiles' | 'bundledDocument' | 'untransformedDocument'
>;

/** A run of characters that can be a JSON number, at least as long as one a double cannot hold. */
const longNumberPattern = /-?\d[\d.]{15,}(?:[eE][+-]?\d+)?/g;

/** A JSON number (RFC 8259 §6). */
const jsonNumberPattern = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;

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
   * @param spec - the loaded spec: its source files give the unchanged input, and its documents the
   *   spec before and after the transforms.
   * @returns the model, or `null` when `targets.openapi` is absent or skipped.
   */
  buildPublication(config: IStainlessConfig, spec: PublishedSpec): IOpenApiPublicationModel | null {
    const openapiTarget = config.targets?.openapi;
    if (openapiTarget === undefined || openapiTarget.skip === true) {
      return null;
    }
    return {
      sourceDocument: this.readSourceDocument(spec),
      untransformedDocument: spec.untransformedDocument,
      transformedDocument: spec.bundledDocument,
      exactNumbers: this.listExactNumbers(spec),
      files: this.listFiles(openapiTarget),
      hasTransforms: (config.openapi?.transforms ?? []).length > 0,
      codeSamples: this.buildCodeSamples(config.openapi),
    };
  }

  private readSourceDocument(spec: PublishedSpec): IOpenApiSourceDocumentModel | null {
    const [sourceFile, ...otherFiles] = spec.sourceFiles;
    if (sourceFile === undefined || otherFiles.length > 0) {
      return null;
    }
    // `ignoreBOM` keeps a byte-order mark in the text: the file is written unchanged (F32).
    const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
    return { path: sourceFile.path, text: decoder.decode(sourceFile.rawBytes) };
  }

  /**
   * Lists the numbers of the spec's files that a double cannot hold. Where two of them share their
   * nearest double, the first one written stands for both.
   */
  private listExactNumbers(spec: PublishedSpec): IOpenApiExactNumberModel[] {
    const textsByValue = new Map<number, string>();
    for (const { rawBytes } of spec.sourceFiles) {
      for (const [text] of new TextDecoder().decode(rawBytes).matchAll(longNumberPattern)) {
        const value = Number(text);
        const isRounded = jsonNumberPattern.test(text) && String(value) !== text;
        if (isRounded && !textsByValue.has(value)) {
          textsByValue.set(value, text);
        }
      }
    }
    return [...textsByValue].map(([value, text]) => ({ value, text }));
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
