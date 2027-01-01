import type { ISchemaStep } from '../interfaces/i-schema-step.js';

/**
 * Schema step 4: the tables of the import from Statuspage (F50, appendix §A), word for word, the notes on them included.
 *
 * @remarks
 * One text for SQLite and D1, as the steps before it, which it only adds to. Once a release has shipped it, it never changes.
 *
 * `importItem` holds other people's addresses for a while; `importedRow` never does. `componentClaim.isImported` is in the
 * appendix with its table.
 */
export const schemaStep4: ISchemaStep = {
  version: 4,
  // The number Preview gets, as steps 2 and 3: none of them has been shipped by a release yet.
  lastReleaseBefore: '0.5.1',
  statements: [
    `CREATE TABLE importItem (                -- staging; deleted when an import ends, or after 7 days
  importId TEXT NOT NULL, kind TEXT NOT NULL, externalId TEXT NOT NULL, documentJson TEXT NOT NULL, state TEXT NOT NULL,
  readAt INTEGER NOT NULL, PRIMARY KEY (importId, kind, externalId)
)`,
    // Set by an import on what it claims itself, so that what was recorded here is known from it.
    `ALTER TABLE componentClaim ADD COLUMN isImported INTEGER NOT NULL DEFAULT 0`,
    `CREATE TABLE importedRow (               -- what an import wrote, to tell an edit made here from an old import; no addresses
  kind TEXT NOT NULL, externalId TEXT NOT NULL, writtenHash TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kind, externalId)
)`,
  ],
};
