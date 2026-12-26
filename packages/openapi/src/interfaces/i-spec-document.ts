import type { IJsonObject } from '@stainlex/config';

import type { IOpenApiDocument } from './i-openapi-document.js';
import type { IPointerPositionIndex } from './i-pointer-position-index.js';
import type { ISpecSourceFile } from './i-spec-source-file.js';

/**
 * An OpenAPI spec, loaded: the files it was read from, its typed content and where each node came
 * from.
 */
export interface ISpecDocument {
  /** The root spec path the caller named, unchanged. */
  path: string;
  /** Every file read, in load order, so the input hash covers the bytes on disk (D24). */
  sourceFiles: readonly ISpecSourceFile[];
  /**
   * The bundled data after `openapi.transforms` but before validation and normalisation, so a 3.1
   * `type: [T, "null"]` is still as written. The mock spec serves it.
   */
  bundledDocument: IJsonObject;
  /**
   * The bundled data as it was before `openapi.transforms`: every root and every file it references
   * in one document, and a Swagger 2.0 spec upgraded. The OpenAPI target publishes it (F32).
   */
  untransformedDocument: IJsonObject;
  /** The typed subset of the spec, with 3.1 nullable types normalised. */
  document: IOpenApiDocument;
  /** The source position of every node, in the file it was read from, and the transform that wrote it. */
  positions: IPointerPositionIndex;
  /** The spec's major.minor version. */
  openapiVersion: '3.0' | '3.1';
}
