/** One file of `targets.openapi.options.files` (F32). */
export interface IOpenApiPublishedFileModel {
  /** The file's name, as the config writes it. */
  fileName: string;
  /** Whether `openapi.transforms` are applied to it. */
  hasTransforms: boolean;
  /** Whether the code samples are written into it. */
  hasCodeSamples: boolean;
}
