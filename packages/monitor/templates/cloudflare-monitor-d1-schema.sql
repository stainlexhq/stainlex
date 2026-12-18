-- The D1 schema of the Cloudflare Workers monitor runner (F48, M16). Written by
-- `stainlex monitor init --target cloudflare-workers` (stainlex __STAINLEX_VERSION__) to `monitor-d1-schema.sql`.
-- Apply it once with `wrangler d1 execute <database> --remote --file monitor-d1-schema.sql`. It is safe to apply
-- again. The tables and columns match the statements the runner runs, so edit it only to add to it.
--
-- _stainlex_monitor_state holds the one state document, so a failure or a recovery is reported once. _stainlex_monitor_lease holds the one
-- run lease, so two overlapping runs never both execute. The row it needs is seeded below, because the runner only
-- updates it. Each run writes 3 rows: the lease taken, the state replaced, the lease given back.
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
-- immutable record per run and _stainlex_monitor_failure one detail per failed check. _stainlex_monitor_summary holds a
-- location's summary header, its `version` raised by each write so a stale writer is refused, and
-- _stainlex_monitor_summary_check one row per check, because a whole summary can pass D1's 2,000,000-byte row limit
-- (100 checks with 400 days kept is 17 MB). A run writes 1 run row, 1 header row, 1 row per check it ran, and 1 failure
-- row per failed check: 3 rows for a one-check run in which nothing failed.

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
  document TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS _stainlex_monitor_summary_check (
  location TEXT NOT NULL,
  checkName TEXT NOT NULL,
  document TEXT NOT NULL,
  PRIMARY KEY (location, checkName)
);
