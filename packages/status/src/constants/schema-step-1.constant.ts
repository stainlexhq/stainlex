import type { ISchemaStep } from '../interfaces/i-schema-step.js';

/**
 * Schema step 1: Preview's tables and indexes (F50, appendix §A), word for word, the notes on its columns included.
 *
 * @remarks
 * One text for SQLite and D1, so it holds no `BEGIN` and no `PRAGMA`. Times are whole milliseconds since 1970, UTC;
 * columns ending in `Json` hold JSON. Once a release has shipped it, it never changes: a new shape is a new step.
 *
 * What the appendix says beside a statement: `lease` has the rows publish, feed, time, mail and backup. Every write a person,
 * a key, the clock or the monitor makes to the page starts with one row in `change`; it is the audit log, and nothing
 * refers to it, so old rows can be deleted.
 */
export const schemaStep1: ISchemaStep = {
  version: 1,
  lastReleaseBefore: null,
  statements: [
    `CREATE TABLE schemaStep (version INTEGER PRIMARY KEY, appliedAt INTEGER NOT NULL)`,
    `CREATE TABLE lease (id TEXT PRIMARY KEY, holder TEXT NOT NULL, expiresAt INTEGER NOT NULL, fileId TEXT)`,
    `CREATE TABLE page (
  id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 1, name TEXT NOT NULL, timeZone TEXT NOT NULL,
  settingsJson TEXT NOT NULL,            -- headline, description, links, colours, images, own CSS and HTML, switches, reminder hours
  suppressionKey TEXT NOT NULL           -- random; keys the hashes in subscriber and suppression
)`,
    `CREATE TABLE publication (
  pageId TEXT PRIMARY KEY REFERENCES page(id), publisherId TEXT NOT NULL, publishedRevision INTEGER NOT NULL,
  serial INTEGER NOT NULL DEFAULT 0, publishedAt INTEGER, passStartedAt INTEGER,
  takenInAt INTEGER,                     -- the last time emergency/ was read and taken in; opens the clock's gate (§5.4)
  restoredAt INTEGER,                    -- set only by \`status restore\`; cleared when an owner has looked (§16.2)
  failingSince INTEGER, lastError TEXT, lastDrillAt INTEGER,
  publishedChangeMark TEXT,              -- the change that publish.json names (adminChangeMark); the clean-up keeps its row
  takenBackChangeMark TEXT,              -- the one it named when a restore took back what is public; it may publish over that alone
  ownAfterRevision INTEGER,              -- after a restore: what was changed here after it was changed in an old copy
  behindSince INTEGER,                   -- since when the page is known to hold changes that are not here (§16.2)
  strayFileCount INTEGER NOT NULL DEFAULT 0  -- how many files in emergency/ are not from stainlex
)`,
    `CREATE TABLE change (
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, guard INTEGER NOT NULL, at INTEGER NOT NULL,
  actorKind TEXT NOT NULL CHECK (actorKind IN ('member','token','monitor','clock','emergency','import','host')),
  actorId TEXT, action TEXT NOT NULL, targetKind TEXT NOT NULL, targetId TEXT, detailJson TEXT NOT NULL,
  mark TEXT                              -- random, made here for each content change; publish.json names it, so never the id
)`,
    `CREATE INDEX changeByTime ON change (pageId, at)`,
    `CREATE INDEX changeByMark ON change (mark) WHERE mark IS NOT NULL`,
    `CREATE TABLE componentGroup (
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, name TEXT NOT NULL, description TEXT, position INTEGER NOT NULL,
  createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
)`,
    `CREATE TABLE component (
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, groupId TEXT REFERENCES componentGroup(id), name TEXT NOT NULL,
  description TEXT, position INTEGER NOT NULL, startDate TEXT, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL,
  ownStatus TEXT NOT NULL DEFAULT 'operational',      -- set by hand; the shown status is the open span below
  isUptimeShown INTEGER NOT NULL DEFAULT 1, isShownOnlyWhenDegraded INTEGER NOT NULL DEFAULT 0,
  isAutomatic INTEGER NOT NULL DEFAULT 0, isAutomaticTold INTEGER NOT NULL DEFAULT 0,
  confirmMs INTEGER NOT NULL DEFAULT 120000, clearMs INTEGER NOT NULL DEFAULT 300000, archivedAt INTEGER
)`,
    `CREATE TABLE componentCheck (
  componentId TEXT NOT NULL REFERENCES component(id), checkName TEXT NOT NULL, fixedStatus TEXT,
  PRIMARY KEY (componentId, checkName)
)`,
    `CREATE TABLE componentStatusSpan (
  id TEXT PRIMARY KEY, componentId TEXT NOT NULL REFERENCES component(id), status TEXT NOT NULL,
  startedAt INTEGER NOT NULL, endedAt INTEGER
)`,
    `CREATE UNIQUE INDEX openSpan ON componentStatusSpan (componentId) WHERE endedAt IS NULL`,
    `CREATE INDEX spanByTime ON componentStatusSpan (componentId, startedAt)`,
    `CREATE TABLE componentClaim (            -- who claimed which status for a component, and when; the spans follow from it
  componentId TEXT NOT NULL REFERENCES component(id),
  claimedBy TEXT NOT NULL,               -- an incident's id, which stays when the incident is deleted; 'hand' for a status set by hand
  status TEXT NOT NULL, startedAt INTEGER NOT NULL, endedAt INTEGER
)`,
    `CREATE UNIQUE INDEX openClaim ON componentClaim (componentId, claimedBy) WHERE endedAt IS NULL`,
    `CREATE INDEX claimByTime ON componentClaim (componentId, startedAt)`,
    `CREATE INDEX claimByMaker ON componentClaim (claimedBy)`,
    `CREATE TABLE componentDay (              -- an imported whole day; it wins over the spans of that day
  componentId TEXT NOT NULL REFERENCES component(id), day TEXT NOT NULL, majorSeconds INTEGER NOT NULL,
  partialSeconds INTEGER NOT NULL, isCorrected INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (componentId, day)
)`,
    `CREATE TABLE incident (                  -- incidents and planned downtime, as in Statuspage
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('incident','maintenance')),
  state TEXT NOT NULL, name TEXT NOT NULL, impact TEXT NOT NULL, impactOverride TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('person','monitor','alert','emergency','import')),
  isAutomatic INTEGER NOT NULL DEFAULT 0, isBackfilled INTEGER NOT NULL DEFAULT 0,
  startedAt INTEGER NOT NULL, createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL, publishedAt INTEGER,
  monitoringAt INTEGER, resolvedAt INTEGER, scheduledFor INTEGER, scheduledUntil INTEGER,
  stepsJson TEXT,                        -- maintenance: which of the steps of §8.2 are on, and which are done
  postmortemText TEXT, postmortemPublishedAt INTEGER, metadataJson TEXT,
  teamRemindersJson TEXT                 -- what the team was already told: { draft: [10,30], open: [3,6], suggestedAt }
)`,
    `CREATE INDEX incidentByState ON incident (pageId, kind, state)`,
    `CREATE INDEX incidentByStart ON incident (pageId, startedAt)`,
    `CREATE TABLE incidentComponent (         -- the status an open incident claims for a component (design §4.3)
  incidentId TEXT NOT NULL REFERENCES incident(id) ON DELETE CASCADE,
  componentId TEXT NOT NULL REFERENCES component(id), status TEXT NOT NULL, PRIMARY KEY (incidentId, componentId)
)`,
    `CREATE TABLE incidentUpdate (
  id TEXT PRIMARY KEY, incidentId TEXT NOT NULL REFERENCES incident(id) ON DELETE CASCADE, state TEXT NOT NULL, body TEXT NOT NULL,
  displayAt INTEGER NOT NULL, createdAt INTEGER NOT NULL, editedAt INTEGER, isPublic INTEGER NOT NULL DEFAULT 1,
  isTellingWanted INTEGER NOT NULL DEFAULT 1,                        -- whether its maker wants people told
  isTold INTEGER NOT NULL DEFAULT 0, componentsJson TEXT NOT NULL    -- [{ id, oldStatus, newStatus, isSaid }]
)`,
    `CREATE INDEX updateByIncident ON incidentUpdate (incidentId, displayAt)`,
    `CREATE TABLE signal (                    -- what the checks say about a component (design §6.4)
  componentId TEXT PRIMARY KEY REFERENCES component(id), state TEXT NOT NULL, failingSince INTEGER, passingSince INTEGER,
  dismissedSince INTEGER,                -- the failingSince a person waved away; nothing opens for it again
  incidentId TEXT REFERENCES incident(id) ON DELETE SET NULL,
  automaticDay TEXT, automaticCount INTEGER NOT NULL DEFAULT 0
)`,
    `CREATE TABLE feedSource (                -- the last good feed of each location (design §6.2); private, as the feed is
  store TEXT NOT NULL, location TEXT NOT NULL, writtenAt INTEGER NOT NULL, readAt INTEGER NOT NULL,
  feedJson TEXT NOT NULL, PRIMARY KEY (store, location)
)`,
    `CREATE TABLE emergencyEntry (            -- one row per file seen in emergency/; a conflict stays until a person decides
  id TEXT PRIMARY KEY, state TEXT NOT NULL CHECK (state IN ('takenIn','conflict','decided')), reason TEXT,
  documentJson TEXT NOT NULL, seenAt INTEGER NOT NULL, isTellingDecided INTEGER NOT NULL DEFAULT 0
)`,
    `CREATE TABLE member (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT, role TEXT NOT NULL CHECK (role IN ('owner','editor','viewer')),
  createdAt INTEGER NOT NULL, lastSignInAt INTEGER, disabledAt INTEGER
)`,
    `CREATE UNIQUE INDEX memberByEmail ON member (email) WHERE email IS NOT NULL`,
    `CREATE TABLE memberIdentity (            -- issuer and subject; never an email address
  issuer TEXT NOT NULL, subject TEXT NOT NULL, memberId TEXT NOT NULL REFERENCES member(id), PRIMARY KEY (issuer, subject)
)`,
    `CREATE TABLE session (
  tokenHash TEXT PRIMARY KEY, memberId TEXT NOT NULL REFERENCES member(id), method TEXT NOT NULL, createdAt INTEGER NOT NULL,
  freshAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL, formToken TEXT NOT NULL
)`,
    `CREATE TABLE signInAttempt (             -- one row per started sign-in: provider state, or an email or host link
  tokenHash TEXT PRIMARY KEY, method TEXT NOT NULL, memberId TEXT, browserHash TEXT, codeVerifier TEXT, nonce TEXT,
  returnTo TEXT, expiresAt INTEGER NOT NULL, usedAt INTEGER
)`,
    `CREATE TABLE apiToken (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, tokenHash TEXT NOT NULL UNIQUE, scope TEXT NOT NULL CHECK (scope IN ('read','write','admin')),
  createdBy TEXT NOT NULL, createdAt INTEGER NOT NULL, expiresAt INTEGER NOT NULL, lastUsedAt INTEGER, revokedAt INTEGER
)`,
    `CREATE TABLE rateCount (bucket TEXT PRIMARY KEY, windowStart INTEGER NOT NULL, count INTEGER NOT NULL)`,
    `CREATE TABLE stoppedPart (               -- a part that does not work, so that the team hears of it once
  part TEXT PRIMARY KEY, stoppedAt INTEGER NOT NULL, isTold INTEGER NOT NULL DEFAULT 0,
  claimedAt INTEGER                      -- since when a server is telling the team; after two minutes another may
)`,
  ],
};
