import { ImportItemKind } from '../enums/import-item-kind.enum.js';
import { ImportItemState } from '../enums/import-item-state.enum.js';
import type { OldSubscriberChoice } from '../enums/old-subscriber-choice.enum.js';
import type { ImportStagingService } from './import-staging.service.js';

/** The one row that the answer has. */
const choiceId = 'oldSubscribers';

/**
 * Keeps what a person answered to the one question of the preview, with the import it is about (F50, design part 3 §13). It goes
 * when the import ends.
 */
export class ImportChoiceService {
  /** @param staging - keeps the answer beside what was read. */
  constructor(private readonly staging: Pick<ImportStagingService, 'find' | 'save'>) {}

  /**
   * Keeps the answer, in place of an earlier one.
   *
   * @param importId - the import.
   * @param oldSubscribers - what becomes of the people who may have been added without being asked.
   */
  async save(importId: string, oldSubscribers: OldSubscriberChoice): Promise<void> {
    await this.staging.save(importId, [
      {
        kind: ImportItemKind.choice,
        externalId: choiceId,
        state: ImportItemState.read,
        document: { oldSubscribers },
      },
    ]);
  }

  /**
   * Reads the answer.
   *
   * @param importId - the import.
   * @returns the answer; `null` while there is none. An import whose report has a question may not go on without it.
   */
  async find(importId: string): Promise<OldSubscriberChoice | null> {
    const item = await this.staging.find(importId, ImportItemKind.choice, choiceId);
    return item?.document.oldSubscribers ?? null;
  }
}
