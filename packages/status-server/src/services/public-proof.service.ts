import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { ImportStagingService } from './import-staging.service.js';
import type { InstatusRow } from './instatus-row.service.js';

/** Looks whether the public page shows something. @returns `null` when nobody could tell now. */
type Look = () => Promise<boolean | null>;

/** Keeps which things the public page shows, so that after a stop nothing is asked for twice (F50, task 1908). It never has their text. */
export class PublicProofService {
  /** @param staging - keeps it. */
  constructor(private readonly staging: Pick<ImportStagingService, 'find' | 'save'>) {}

  /**
   * Finds out whether readers see something.
   *
   * @param importId - the import.
   * @param row - the thing, with its id and the time at which it was changed last.
   * @param look - asks the public page, when nothing is known of this version of it. A trouble that passes is no answer: it is not kept.
   * @returns whether they do, as far as anybody can tell now.
   */
  async resolve(importId: string, row: InstatusRow, look: Look): Promise<boolean> {
    const { publicProof: kind } = ImportItemKind;
    const [externalId, updatedAt] = [row.id(), row.time('updatedAt')];
    const known = await this.staging.find(importId, kind, externalId);
    if (known?.document.updatedAt === updatedAt) return known.document.isPublic;
    const isPublic = await look();
    if (isPublic === null) return false;
    await this.staging.save(importId, [
      { kind, externalId, state: ImportItemState.read, document: { updatedAt, isPublic } },
    ]);
    return isPublic;
  }
}
