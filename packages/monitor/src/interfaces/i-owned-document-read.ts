/**
 * What is stored of a document a run writes several times (F50, appendix 2 §G).
 */
export interface IOwnedDocumentRead {
  /** The stored text; `null` when it is missing or cannot be read. */
  text: string | null;
  /** The store's revision of it; `null` without one. */
  revision: string | null;
}
