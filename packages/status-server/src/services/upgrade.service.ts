import { logLine, type LogLine, type SchemaStepService } from '@stainlex/status';

import type { IUpgradedDatabase } from '../interfaces/i-upgraded-database.js';
import { describeFailure } from './describe-failure.function.js';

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
   * @param reportFailure - writes a line to the log.
   */
  constructor(
    private readonly schemaSteps: SchemaStepService,
    private readonly database: IUpgradedDatabase,
    private readonly reportFailure: (line: LogLine) => void,
  ) {}

  /**
   * Keeps a copy if there is something to change, and then changes it. Without a copy, it changes nothing.
   *
   * What was deleted is cleared as well, once for each file, whether or not a step is due: 0.5.0 and the first builds of Core left
   * it readable. The file itself is marked, so one that 0.5.1 cleared is not written anew.
   *
   * @throws {SchemaStepFailedException} when a step fails: nothing is changed, and it says what to do next.
   * @throws {DatabaseUnusableException} when the database cannot be used, or there is no room for the copy.
   */
  async upgrade(): Promise<void> {
    const isPending = await this.schemaSteps.isUpgradePending();
    const copyPath = isPending ? await this.database.keepCopyOfSchema() : null;
    await this.clearDeleted();
    await this.schemaSteps.applyPendingSteps(copyPath);
  }

  /** Clears the database. Without room for that the server works as before, so it says so and starts; the next start tries again. */
  private async clearDeleted(): Promise<void> {
    try {
      await this.database.clearDeletedOnce();
    } catch (error) {
      this.reportFailure(
        logLine`What was deleted with stainlex 0.5.0 can still be read in the database file and its backups, because the file could not be written anew. The next start tries again. ${describeFailure(error)}`,
      );
    }
  }
}
