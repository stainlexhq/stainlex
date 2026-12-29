import type { IMonitorStateWriteOutcome } from './i-monitor-state-write-outcome.js';
import type { IOwnedDocumentRead } from './i-owned-document-read.js';

/**
 * A stored document one run writes several times: the state, or its location's summary (F50, appendix 2 §G).
 */
export interface IOwnedDocument<T> {
  /** The text the store keeps for a value. */
  toText(value: T): string;
  /** Replaces the document, over the revision given. */
  write(value: T, revision: string | null): Promise<IMonitorStateWriteOutcome>;
  /** Reads what is stored now. */
  read(): Promise<IOwnedDocumentRead>;
}
