/** The input spec as one file (F32). */
export interface IOpenApiSourceDocumentModel {
  /** The path the spec was read from; its extension says whether it is JSON or YAML. */
  path: string;
  /** The file's text, before any transform. */
  text: string;
}
