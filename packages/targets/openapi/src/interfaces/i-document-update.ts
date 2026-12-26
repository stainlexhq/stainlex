import type { IOpenApiExactNumberModel } from '@stainlex/sdk-model';
import type { Document } from 'yaml';

/** What every step of one document's update needs. */
export interface IDocumentUpdate {
  /** The document being changed. */
  document: Document;
  /** The spec's numbers a double cannot hold, for values the transforms moved. */
  exactNumbers: readonly IOpenApiExactNumberModel[];
}
