import type { IDocumentProgress } from '../interfaces/i-document-progress.js';
import type { IMonitorStateWriteOutcome } from '../interfaces/i-monitor-state-write-outcome.js';
import type { IOwnedDocument } from '../interfaces/i-owned-document.js';

/**
 * Replaces a document this run may have written before (F50, appendix 2 §G).
 *
 * @remarks
 * A write whose answer was lost may still have landed, and then the revision the run holds is an old one. So a conflict
 * is checked once: when what is stored is the text this run wrote last, the run goes on from its revision. Without that,
 * a run's last state would be refused after its alerts went out, and the next run would send them again. Any other
 * stored text is another run's and stays.
 *
 * @param document - the stored document.
 * @param value - what to keep.
 * @param progress - where the run stands with the document; it is brought up to date.
 * @returns the write's outcome. A store that rejects rejects here too.
 */
export async function replaceOwnedDocument<T>(
  document: IOwnedDocument<T>,
  value: T,
  progress: IDocumentProgress,
): Promise<IMonitorStateWriteOutcome> {
  const text = document.toText(value);
  const { lastText } = progress;
  progress.lastText = text;
  let outcome = await document.write(value, progress.revision);
  if (outcome.isConflict) {
    const stored = await document.read();
    if (stored.text === text) {
      outcome = { isWritten: true, problem: null, isConflict: false, revision: stored.revision };
    } else if (lastText !== null && stored.text === lastText) {
      outcome = await document.write(value, stored.revision);
    }
  }
  if (outcome.isWritten) {
    progress.revision = outcome.revision ?? null;
  }
  return outcome;
}
