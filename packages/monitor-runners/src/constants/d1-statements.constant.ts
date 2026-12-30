/**
 * The SQL the D1 state store and lease run (F48, M16 appendix §C.1 and §C.2): the one copy the schema file
 * `monitor-d1-schema.sql` (task 1032) is checked against.
 *
 * @remarks
 * A run writes 3 rows whatever the check count: the lease taken, the state replaced, the lease given back, and one more
 * for each time it stores its finished checks, at most every 15 s. The free tier allows 100,000 rows written a day. The upsert in `writeState` is UNCONFIRMED for D1 (facts G8).
 */
export const d1Statements = {
  /** Reads the state document. */
  readState: "SELECT document FROM _stainlex_monitor_state WHERE id = 'state'",
  /** Replaces the state document: `?1` the document, `?2` the epoch milliseconds. */
  writeState:
    "INSERT INTO _stainlex_monitor_state (id, document, updatedAt) VALUES ('state', ?1, ?2) ON CONFLICT(id) DO UPDATE SET document = excluded.document, updatedAt = excluded.updatedAt",
  /** Takes the lease when it has expired: `?1` the holder, `?2` its deadline, `?3` now. */
  takeLease:
    "UPDATE _stainlex_monitor_lease SET holder = ?1, expiresAt = ?2 WHERE id = 'run' AND expiresAt <= ?3",
  /** Frees the lease when the holder still holds it: `?1` the holder. */
  giveBackLease:
    "UPDATE _stainlex_monitor_lease SET expiresAt = 0 WHERE id = 'run' AND holder = ?1",
} as const;

/** How long a taken lease lasts: 15 minutes, the Worker's wall limit (appendix §C.2). */
export const d1LeaseDurationMs = 900_000;

/** The most bytes of summary text in one chunk row: under D1's 100,000-byte statement limit whether or not a bound value counts toward it (facts G4). */
export const d1SummaryChunkMaxBytes = 90_000;

/**
 * The SQL the D1 run history store runs (F48 M17, appendix §C.2 and its amendment of 2026-12-18): the one copy
 * `monitor-d1-schema.sql` is checked against.
 *
 * @remarks
 * A summary is compact JSON split into chunk rows of at most `d1SummaryChunkMaxBytes`, each stamped with a version,
 * because a whole summary can pass D1's 2,000,000-byte row limit (facts G4). The header row names the committed version
 * and its chunk count, so a reader reads only complete, committed chunks. A write inserts the new version's chunks,
 * commits by a conditional header update, then deletes older chunks. A create-only write is `INSERT OR IGNORE`, whose
 * zero changes mean the row exists. `ON CONFLICT ... DO UPDATE` is not used; the row-value `IN`, `ROW_NUMBER()` and
 * subquery forms below are SQLite features whose support in D1 is UNCONFIRMED (raw 14 is silent).
 */
export const d1HistoryStatements = {
  /** Creates a run row: `?1` runId, `?2` location, `?3` startedAt, `?4` the record's text. */
  insertRun:
    'INSERT OR IGNORE INTO _stainlex_monitor_run (runId, location, startedAt, document) VALUES (?1, ?2, ?3, ?4)',
  /** Replaces the text of a run's own row: `?1` runId, `?2` the record's text. */
  updateRun: 'UPDATE _stainlex_monitor_run SET document = ?2 WHERE runId = ?1',
  /** Creates a failure row: `?1` runId, `?2` location, `?3` checkName, `?4` startedAt, `?5` the detail's text. */
  insertFailure:
    'INSERT OR IGNORE INTO _stainlex_monitor_failure (runId, location, checkName, startedAt, document) VALUES (?1, ?2, ?3, ?4, ?5)',
  /** Reads one location's summary header. */
  readSummaryHeader:
    'SELECT location, version, chunkCount FROM _stainlex_monitor_summary WHERE location = ?1',
  /** Reads every location's summary header. */
  listSummaryHeaders:
    'SELECT location, version, chunkCount FROM _stainlex_monitor_summary ORDER BY location',
  /** Reads the chunks of one version of a location's summary: `?1` location, `?2` version. */
  readSummaryChunks:
    'SELECT location, version, chunkIndex, document FROM _stainlex_monitor_summary_chunk WHERE location = ?1 AND version = ?2 ORDER BY chunkIndex',
  /** Reads the committed version's chunks of every location. */
  listSummaryChunks:
    'SELECT c.location AS location, c.version AS version, c.chunkIndex AS chunkIndex, c.document AS document FROM _stainlex_monitor_summary_chunk c JOIN _stainlex_monitor_summary s ON s.location = c.location AND s.version = c.version ORDER BY c.location, c.chunkIndex',
  /** Clears the chunks a failed write left above the version a write read, never the committed one: `?1` location, `?2` the version read. */
  deleteSummaryChunksAbove:
    'DELETE FROM _stainlex_monitor_summary_chunk WHERE location = ?1 AND version > ?2 AND version <> COALESCE((SELECT version FROM _stainlex_monitor_summary WHERE location = ?1), 0)',
  /** Inserts one chunk of a new version: `?1` location, `?2` version, `?3` chunkIndex, `?4` the text. */
  insertSummaryChunk:
    'INSERT INTO _stainlex_monitor_summary_chunk (location, version, chunkIndex, document) VALUES (?1, ?2, ?3, ?4)',
  /** Commits a location's first summary at version 1: `?1` location, `?2` chunkCount. */
  insertSummaryHeader:
    'INSERT OR IGNORE INTO _stainlex_monitor_summary (location, version, chunkCount) VALUES (?1, 1, ?2)',
  /** Commits the next version only while the version read is current: `?1` location, `?2` chunkCount, `?3` the version read. */
  updateSummaryHeader:
    'UPDATE _stainlex_monitor_summary SET version = ?3 + 1, chunkCount = ?2 WHERE location = ?1 AND version = ?3',
  /** Deletes the chunks of versions before a committed one: `?1` location, `?2` the committed version. */
  deleteSummaryChunksBefore:
    'DELETE FROM _stainlex_monitor_summary_chunk WHERE location = ?1 AND version < ?2',
  /** Deletes a location's chunks of versions below the committed one, which prune sweeps; a higher, uncommitted version belongs to a writer mid-commit and stays: `?1` location. */
  deleteSummaryChunksStale:
    'DELETE FROM _stainlex_monitor_summary_chunk WHERE location = ?1 AND version < (SELECT version FROM _stainlex_monitor_summary WHERE location = ?1)',
  /** Reads a check's newest failure details: `?1` location, `?2` checkName, `?3` how many. */
  readFailureDetails:
    'SELECT document FROM _stainlex_monitor_failure WHERE location = ?1 AND checkName = ?2 ORDER BY startedAt DESC, runId DESC LIMIT ?3',
  /** Deletes a location's run rows that started before a UTC day: `?1` location, `?2` the day, `yyyy-mm-dd`. */
  deleteRunsBefore: 'DELETE FROM _stainlex_monitor_run WHERE location = ?1 AND startedAt < ?2',
  /** Creates a quorum claim, create-only by the `(checkName, seq)` primary key: `?1` checkName, `?2` seq, `?3` the claim's text. */
  insertClaim:
    'INSERT OR IGNORE INTO _stainlex_monitor_claim (checkName, seq, document) VALUES (?1, ?2, ?3)',
  /** Reads a check's newest quorum claims, newest first: `?1` checkName, `?2` how many. */
  readClaims:
    'SELECT document FROM _stainlex_monitor_claim WHERE checkName = ?1 ORDER BY seq DESC LIMIT ?2',
  /** Deletes each check's failure rows beyond its newest: `?1` location, `?2` how many to keep. */
  deleteFailuresBeyond:
    'DELETE FROM _stainlex_monitor_failure WHERE location = ?1 AND (runId, checkName) IN (SELECT runId, checkName FROM (SELECT runId, checkName, ROW_NUMBER() OVER (PARTITION BY checkName ORDER BY startedAt DESC, runId DESC) AS position FROM _stainlex_monitor_failure WHERE location = ?1) WHERE position > ?2)',
} as const;

/** The most checks in one group row of a day (F50, appendix 2 §G); its bytes are held to `d1SummaryChunkMaxBytes`. */
export const d1DayGroupMaxChecks = 200;

/** Whether a day still is as it was read: its first group starts with the header read, or, for `''`, is missing. */
const isDayUnchanged = (header: string): string =>
  `COALESCE((SELECT substr(document, 1, max(1, length(${header}))) FROM _stainlex_monitor_day WHERE location = ?1 AND day = ?2 AND groupIndex = 0), '') = ${header}`;

/**
 * The SQL of the daily figures (F50, appendix 2 §G), one row per group of checks, location and day.
 *
 * @remarks
 * A day is replaced in one `batch`, which D1 runs as one transaction (D1-BATCH). Every statement does nothing when the
 * day changed since it was read, and the first group is written last, because it is what the others look at.
 */
export const d1DayStatements = {
  /** Reads the groups of a location's days: `?1` location, `?2` the oldest day, `?3` the newest. */
  readDays:
    'SELECT day, groupIndex, document FROM _stainlex_monitor_day WHERE location = ?1 AND day >= ?2 AND day <= ?3 ORDER BY day, groupIndex',
  /** Writes one group: `?1` location, `?2` day, `?3` groupIndex, `?4` the text, `?5` the header read. */
  replaceGroup: `INSERT OR REPLACE INTO _stainlex_monitor_day (location, day, groupIndex, document) SELECT ?1, ?2, ?3, ?4 WHERE ${isDayUnchanged('?5')}`,
  /** Deletes the groups a day no longer has: `?1` location, `?2` day, `?3` how many it has, `?4` the header read. */
  deleteGroupsFrom: `DELETE FROM _stainlex_monitor_day WHERE location = ?1 AND day = ?2 AND groupIndex >= ?3 AND ${isDayUnchanged('?4')}`,
  /** Deletes a location's days before a UTC day: `?1` location, `?2` the day, `yyyy-mm-dd`. */
  deleteDaysBefore: 'DELETE FROM _stainlex_monitor_day WHERE location = ?1 AND day < ?2',
} as const;

/** Creates the table of the daily figures, as `monitor-d1-schema.sql` does; a database made before F50 lacks it. */
export const d1DayTableSql =
  'CREATE TABLE IF NOT EXISTS _stainlex_monitor_day (location TEXT NOT NULL, day TEXT NOT NULL, groupIndex INTEGER NOT NULL, document TEXT NOT NULL, PRIMARY KEY (location, day, groupIndex));';
