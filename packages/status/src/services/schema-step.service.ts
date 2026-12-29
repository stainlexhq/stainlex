import type { IClock } from '@stainlex/writer-kit';

import { schemaSteps } from '../constants/schema-steps.constant.js';
import { DatabaseUnusableException } from '../exceptions/database-unusable.exception.js';
import { SchemaStepFailedException } from '../exceptions/schema-step-failed.exception.js';
import type { ISchemaStep } from '../interfaces/i-schema-step.js';
import type { IStatusStatement } from '../interfaces/i-status-statement.js';
import type { IStatusDatabase } from '../ports/status-database.port.js';
import { readSchemaVersion } from './read-schema-version.function.js';

/**
 * Brings a status database to the schema this release needs (F50, design part 3 §16.3).
 *
 * @remarks
 * Every step a database lacks runs in one batch with the rows that record them, so an upgrade happens whole or not at
 * all. The caller backs the database up first.
 */
export class SchemaStepService {
  /**
   * @param database - the database to upgrade.
   * @param clock - the only source of now, for when a step was applied.
   * @param steps - every step in order; the release's own unless a test gives others.
   */
  constructor(
    private readonly database: IStatusDatabase,
    private readonly clock: IClock,
    private readonly steps: readonly ISchemaStep[] = schemaSteps,
  ) {}

  /**
   * Tells whether {@link applyPendingSteps} is about to change a database that is in use, so that it is worth a copy first.
   *
   * @returns whether it lacks a step; a new database, which has none at all, holds nothing to copy.
   */
  async isUpgradePending(): Promise<boolean> {
    const appliedVersion = await readSchemaVersion(this.database);
    return appliedVersion > 0 && this.steps.some(({ version }) => version > appliedVersion);
  }

  /**
   * Applies the steps the database lacks; does nothing when it lacks none.
   *
   * @param copyPath - the copy that was made for it, which a failure names; `null` for none.
   * @throws {SchemaStepFailedException} when a step fails: nothing is changed, and it names the release to return to.
   * @throws {DatabaseUnusableException} when the database itself cannot be used.
   */
  async applyPendingSteps(copyPath: string | null = null): Promise<void> {
    const appliedVersion = await readSchemaVersion(this.database);
    const pendingSteps = this.steps.filter((step) => step.version > appliedVersion);
    const firstStep = pendingSteps[0];
    const lastStep = pendingSteps.at(-1);
    if (firstStep === undefined || lastStep === undefined) return;
    try {
      await this.database.writeBatch(pendingSteps.flatMap((step) => this.toStatements(step)));
    } catch (error) {
      if (error instanceof DatabaseUnusableException) throw error;
      // Two servers may start on one file at the same moment: the second finds the steps already taken.
      if ((await readSchemaVersion(this.database)) >= lastStep.version) return;
      const reason = error instanceof Error ? error.message : String(error);
      throw new SchemaStepFailedException(
        lastStep.version,
        firstStep.lastReleaseBefore,
        reason,
        copyPath,
      );
    }
  }

  /**
   * Lists what one step runs.
   *
   * @param step - a step to apply.
   * @returns its statements, then the one that records it.
   */
  private toStatements(step: ISchemaStep): IStatusStatement[] {
    return [
      ...step.statements.map((sql) => ({ sql, values: [] })),
      {
        sql: 'INSERT INTO schemaStep (version, appliedAt) VALUES (?1, ?2)',
        values: [step.version, this.clock.now().getTime()],
      },
    ];
  }
}
