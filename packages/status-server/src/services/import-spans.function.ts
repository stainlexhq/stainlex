import type { IImportEventParts } from '../interfaces/i-import-writing.js';
import { toImportRequest } from './import-request.function.js';
import { pause } from './pause.function.js';

/**
 * Works out what the components showed, after incidents or maintenances came over (F50, design part 3 §13): in portions, between which
 * the server answers.
 *
 * @param parts - what writes it.
 * @param pageId - the page here.
 * @param beforeBatch - as in `IImportTarget`.
 */
export async function rebuildImportedSpans(
  { eventImports, random }: Pick<IImportEventParts, 'eventImports' | 'random'>,
  pageId: string,
  beforeBatch?: () => Promise<void>,
): Promise<void> {
  for (const componentIds of await eventImports.listSpanPortions()) {
    await beforeBatch?.();
    await eventImports.rebuildSpans(toImportRequest(random, pageId), componentIds);
    await pause(0, new AbortController().signal);
  }
}
