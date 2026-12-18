/**
 * The SQL the D1 state store and lease run (F48, M16 appendix §C.1 and §C.2): the one copy the schema file
 * `monitor-d1-schema.sql` (task 1032) is checked against.
 *
 * @remarks
 * Each run writes 3 rows whatever the check count: the lease taken, the state replaced, the lease given back. The
 * free tier allows 100,000 rows written a day. The upsert in `writeState` is UNCONFIRMED for D1 (facts G8).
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

/**
 * The SQL the D1 run history store runs (F48 M17, appendix §C.2): the one copy `monitor-d1-schema.sql` is checked
 * against.
 *
 * @remarks
 * A run writes a run row, the summary's header row (its `version` raised) and one row per check the run selected, so
 * 3 rows for a one-check run in which nothing failed, plus one failure row per failed check. The summary is split into a
 * header and one row per check because a whole summary can pass D1's 2,000,000-byte row limit (facts G4): at 100
 * checks it is 1.9 MB with the default 30 days and 17 MB at 400. A create-only write is `INSERT OR IGNORE`, whose
 * zero changes mean the row exists.
 */
export const d1HistoryStatements = {
  /** Creates a run row: `?1` runId, `?2` location, `?3` startedAt, `?4` the record's text. */
  insertRun:
    'INSERT OR IGNORE INTO _stainlex_monitor_run (runId, location, startedAt, document) VALUES (?1, ?2, ?3, ?4)',
  /** Creates a failure row: `?1` runId, `?2` location, `?3` checkName, `?4` startedAt, `?5` the detail's text. */
  insertFailure:
    'INSERT OR IGNORE INTO _stainlex_monitor_failure (runId, location, checkName, startedAt, document) VALUES (?1, ?2, ?3, ?4, ?5)',
  /** Reads one location's summary header. */
  readSummaryHeader:
    'SELECT location, version, document FROM _stainlex_monitor_summary WHERE location = ?1',
  /** Reads every location's summary header. */
  listSummaryHeaders:
    'SELECT location, version, document FROM _stainlex_monitor_summary ORDER BY location',
  /** Reads one location's check rows. */
  readSummaryChecks:
    'SELECT location, checkName, document FROM _stainlex_monitor_summary_check WHERE location = ?1 ORDER BY checkName',
  /** Reads every location's check rows. */
  listSummaryChecks:
    'SELECT location, checkName, document FROM _stainlex_monitor_summary_check ORDER BY location, checkName',
  /** Creates a location's first header at version 1: `?1` location, `?2` the header's text. */
  insertSummaryHeader:
    'INSERT OR IGNORE INTO _stainlex_monitor_summary (location, version, document) VALUES (?1, 1, ?2)',
  /** Replaces a header only at the version read: `?1` location, `?2` the header's text, `?3` the version read. */
  updateSummaryHeader:
    'UPDATE _stainlex_monitor_summary SET version = version + 1, document = ?2 WHERE location = ?1 AND version = ?3',
  /** Replaces one check row: `?1` location, `?2` checkName, `?3` the check's text. */
  writeSummaryCheck:
    'INSERT INTO _stainlex_monitor_summary_check (location, checkName, document) VALUES (?1, ?2, ?3) ON CONFLICT(location, checkName) DO UPDATE SET document = excluded.document',
  /** Reads a check's newest failure details: `?1` location, `?2` checkName, `?3` how many. */
  readFailureDetails:
    'SELECT document FROM _stainlex_monitor_failure WHERE location = ?1 AND checkName = ?2 ORDER BY startedAt DESC, runId DESC LIMIT ?3',
  /** Deletes a location's run rows that started before a UTC day: `?1` location, `?2` the day, `yyyy-mm-dd`. */
  deleteRunsBefore: 'DELETE FROM _stainlex_monitor_run WHERE location = ?1 AND startedAt < ?2',
  /** Deletes each check's failure rows beyond its newest: `?1` location, `?2` how many to keep. */
  deleteFailuresBeyond:
    'DELETE FROM _stainlex_monitor_failure WHERE location = ?1 AND (runId, checkName) IN (SELECT runId, checkName FROM (SELECT runId, checkName, ROW_NUMBER() OVER (PARTITION BY checkName ORDER BY startedAt DESC, runId DESC) AS position FROM _stainlex_monitor_failure WHERE location = ?1) WHERE position > ?2)',
} as const;
