import type { SchemaStepService } from '@stainlex/status';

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
   * @param keepCopy - keeps a whole and checked copy of the database beside it, and gives its path.
   */
  constructor(
    private readonly schemaSteps: SchemaStepService,
    private readonly keepCopy: () => Promise<string>,
  ) {}

  /**
   * Keeps a copy if there is something to change, and then changes it. Without a copy, it changes nothing.
   *
   * @throws {SchemaStepFailedException} when a step fails: nothing is changed, and it says what to do next.
   * @throws {DatabaseUnusableException} when the database cannot be used, or there is no room for the copy.
   */
  async upgrade(): Promise<void> {
    const copyPath = (await this.schemaSteps.isUpgradePending()) ? await this.keepCopy() : null;
    await this.schemaSteps.applyPendingSteps(copyPath);
  }
}
