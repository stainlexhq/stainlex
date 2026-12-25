import type { IOpenApiCodeSampleModel } from './i-openapi-code-sample-model.js';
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
   * The files `targets.openapi.options.files` names, in config order, which replace the default ones;
   * empty for the defaults.
   */
  files: readonly IOpenApiPublishedFileModel[];
  /** Whether the config sets any `openapi.transforms`, which adds the default transformed file. */
  hasTransforms: boolean;
  /** The code samples to write, or `null` when `openapi.code_samples` is not set. */
  codeSamples: IOpenApiCodeSampleModel | null;
}
