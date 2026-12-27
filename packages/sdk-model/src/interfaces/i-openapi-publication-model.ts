import type { IJsonObject } from '@stainlex/config';

import type { IOpenApiCodeSampleModel } from './i-openapi-code-sample-model.js';
import type { IOpenApiExactNumberModel } from './i-openapi-exact-number-model.js';
import type { IOpenApiPublishedFileModel } from './i-openapi-published-file-model.js';
import type { IOpenApiSourceDocumentModel } from './i-openapi-source-document-model.js';

/**
 * What the OpenAPI target publishes (F32, F36; M20 task 1547), so its writer never reads the config
 * or the spec (R56).
 */
export interface IOpenApiPublicationModel {
  /**
   * The input spec, for the file written unchanged; `null` when the spec was read from several files,
   * so no single input file is the whole spec.
   */
  sourceDocument: IOpenApiSourceDocumentModel | null;
  /**
   * The spec before the transforms, as one document: what is published when
   * {@link sourceDocument} is `null`. A Swagger 2.0 spec is upgraded in it.
   */
  untransformedDocument: IJsonObject;
  /** The spec after the transforms, which the SDKs are generated from. */
  transformedDocument: IJsonObject;
  /** The spec's numbers that the two documents hold only nearly, in the order the files write them. */
  exactNumbers: readonly IOpenApiExactNumberModel[];
  /**
   * The files `targets.openapi.options.files` names, in config order, which replace the default ones;
   * empty for the defaults.
   */
  files: readonly IOpenApiPublishedFileModel[];
  /** Whether the config sets any `openapi.transforms`, which adds the default transformed file. */
  hasTransforms: boolean;
  /** The code samples to write, or `null` when `openapi.code_samples` is not set. */
  codeSamples: IOpenApiCodeSampleModel | null;
}
