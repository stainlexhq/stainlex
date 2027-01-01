import { ChangeActorKind, createStatusId, type IContentRequest } from '@stainlex/status';
import type { IRandom } from '@stainlex/writer-kit';

/**
 * Makes the request of one write of an import. The change log says "The import", whoever started it.
 *
 * @param random - for the id of the change.
 * @param pageId - the page here.
 * @returns the request. It has looked at nothing: each write reads what it needs.
 */
export function toImportRequest(random: IRandom, pageId: string): IContentRequest {
  const actor = { kind: ChangeActorKind.import, id: null };
  return { seenRevision: null, change: { id: createStatusId(random), pageId, actor } };
}
