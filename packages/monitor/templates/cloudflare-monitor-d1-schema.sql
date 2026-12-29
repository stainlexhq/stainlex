-- The D1 schema of the Cloudflare Workers monitor runner (F48, M16). Written by
-- `stainlex monitor init --target cloudflare-workers` (stainlex __STAINLEX_VERSION__) to `monitor-d1-schema.sql`.
-- Apply it once with `wrangler d1 execute <database> --remote --file monitor-d1-schema.sql`. It is safe to apply
-- again. The tables and columns match the statements the runner runs, so edit it only to add to it.
--
-- _stainlex_monitor_state holds the one state document, so a failure or a recovery is reported once. _stainlex_monitor_lease holds the one
-- run lease, so two overlapping runs never both execute. The row it needs is seeded below, because the runner only
-- updates it. Each run writes 3 rows: the lease taken, the state replaced, the lease given back. A run longer than 15 s
-- replaces the state again, 1 row each time, at most every 15 s.
--
-- UNCONFIRMED (raw 12 G8): that D1 accepts the runner's `INSERT ... ON CONFLICT(id) DO UPDATE` upsert on
-- _stainlex_monitor_state. The page says only that D1 is compatible with most of SQLite.

CREATE TABLE IF NOT EXISTS _stainlex_monitor_state (
  id TEXT PRIMARY KEY,
  document TEXT NOT NULL,
  updatedAt INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS _stainlex_monitor_lease (
  id TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  expiresAt INTEGER NOT NULL
);

INSERT OR IGNORE INTO _stainlex_monitor_lease (id, holder, expiresAt) VALUES ('run', '', 0);

-- The run history (F48 M17, `--history`), kept only when a run is given a history. _stainlex_monitor_run holds one
-- record per run, which only that run replaces while it lasts, and _stainlex_monitor_failure one detail per failed check. A location's summary is compact
-- JSON split into chunk rows of at most 90,000 bytes in _stainlex_monitor_summary_chunk, each stamped with a version,
-- because a whole summary can pass D1's 2,000,000-byte row limit and a statement is held to 100,000 bytes. A write
-- inserts the new version's chunks, then commits with a conditional update of the one row of _stainlex_monitor_summary,
-- which names the committed version and its chunk count, so a reader never sees a half-written summary and a stale
-- writer is refused. The chunks of older versions are then deleted. A run writes 1 run row, the new chunks, 1 header row
-- and 1 failure row per failed check, and deletes the old chunks: 2 + 2 x chunks rows at most when nothing failed, 4
-- for a small summary.

CREATE TABLE IF NOT EXISTS _stainlex_monitor_run (
  runId TEXT PRIMARY KEY,
  location TEXT NOT NULL,
  startedAt TEXT NOT NULL,
  document TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS _stainlex_monitor_run_location_startedAt ON _stainlex_monitor_run (location, startedAt);

CREATE TABLE IF NOT EXISTS _stainlex_monitor_failure (
  runId TEXT NOT NULL,
  location TEXT NOT NULL,
  checkName TEXT NOT NULL,
  startedAt TEXT NOT NULL,
  document TEXT NOT NULL,
  PRIMARY KEY (runId, checkName)
);

CREATE INDEX IF NOT EXISTS _stainlex_monitor_failure_location_check_startedAt ON _stainlex_monitor_failure (location, checkName, startedAt);

CREATE TABLE IF NOT EXISTS _stainlex_monitor_summary (
  location TEXT PRIMARY KEY,
  version INTEGER NOT NULL,
  chunkCount INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS _stainlex_monitor_summary_chunk (
  location TEXT NOT NULL,
  version INTEGER NOT NULL,
  chunkIndex INTEGER NOT NULL,
  document TEXT NOT NULL,
  PRIMARY KEY (location, version, chunkIndex)
);

-- The quorum's claims across locations (M17 design 2 §7.5), written only under `quorum.minFailingLocations` above 1:
-- one row per change of a check, created with INSERT OR IGNORE, so of several locations claiming one seq exactly one
-- inserts the row and sends the change.

CREATE TABLE IF NOT EXISTS _stainlex_monitor_claim (
  checkName TEXT NOT NULL,
  seq INTEGER NOT NULL,
  document TEXT NOT NULL,
  PRIMARY KEY (checkName, seq)
);

-- The figures of each check by UTC day (F50), which outlive the run records: kept 400 days. A database made before this
-- table was added needs it once, and until then the days stay in the summary. Applying this file again adds it. One row
-- holds a group of at most 200 checks or 90,000 bytes, in name order. A run replaces the rows of the day it started in
-- one batch each time it writes: 1 row for up to 200 checks.

CREATE TABLE IF NOT EXISTS _stainlex_monitor_day (
  location TEXT NOT NULL,
  day TEXT NOT NULL,
  groupIndex INTEGER NOT NULL,
  document TEXT NOT NULL,
  PRIMARY KEY (location, day, groupIndex)
);
