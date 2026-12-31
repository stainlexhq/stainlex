import type { SchemaStepService } from '@stainlex/status';

import type { IUpgradedDatabase } from '../interfaces/i-upgraded-database.js';

/**
 * Brings the database to the schema of this release when the server starts, with a way back (F50, design part 3 §16.3).
 *
 * @remarks
 * It runs before anything opens the public store. So after a failure the page is as it was, and the release before runs on the
 * database as if nobody had tried.
 */
export class UpgradeService {
  /**
   * @param schemaSteps - applies the steps, all or none.
   * @param database - keeps a whole and checked copy of the database beside it, and clears what was deleted from it.
   */
  constructor(
    private readonly schemaSteps: SchemaStepService,
    private readonly database: IUpgradedDatabase,
  ) {}

  /**
   * Keeps a copy if there is something to change, and then changes it. Without a copy, it changes nothing.
   *
   * What was deleted is cleared before the steps, so that no upgraded database was left out: earlier releases left it readable.
   *
   * @throws {SchemaStepFailedException} when a step fails: nothing is changed, and it says what to do next.
   * @throws {DatabaseUnusableException} when the database cannot be used, or there is no room for the copy.
   */
  async upgrade(): Promise<void> {
    if (!(await this.schemaSteps.isUpgradePending())) {
      await this.schemaSteps.applyPendingSteps();
      return;
    }
    const copyPath = await this.database.keepCopyOfSchema();
    await this.database.clearDeleted();
    await this.schemaSteps.applyPendingSteps(copyPath);
  }
}
