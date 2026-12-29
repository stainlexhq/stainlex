import type { ILiveDocument } from '@stainlex/status';

/**
 * Reads the text of a `live.json` that a stranger may have sent (F50, design appendix §F).
 *
 * @param text - the text.
 * @returns the document; `null` when it is something else.
 */
export function parseLiveDocument(text: string): ILiveDocument | null {
  try {
    const document = JSON.parse(text) as Partial<ILiveDocument> | null;
    return typeof document?.serial === 'number' &&
      !Number.isNaN(Date.parse(document.checkedAt ?? ''))
      ? (document as ILiveDocument)
      : null;
  } catch {
    return null;
  }
}
