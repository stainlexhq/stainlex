/** One step that brings the status database from one schema version to the next (F50, design part 3 §16.3). */
export interface ISchemaStep {
  /** The schema version the database has after this step; the first is 1 and each step adds 1. */
  readonly version: number;
  /** The last stainlex release that runs on the schema before this step; `null` for the first, which has none. */
  readonly lastReleaseBefore: string | null;
  /** The SQL, one statement each, in order, that both SQLite and D1 run. */
  readonly statements: readonly string[];
}
