import type { ISchemaStep } from '../interfaces/i-schema-step.js';

/**
 * Schema step 2: Core's tables and indexes (F50, appendix §A), word for word, the notes on its columns included.
 *
 * @remarks
 * One text for SQLite and D1, as step 1, which it only adds to. Once a release has shipped it, it never changes.
 *
 * What the appendix says beside a statement: a notice is one thing to tell people. Its subject has no key, so whoever
 * deletes the subject deletes its notices by hand; a delivery is one person and one notice. `mailTest` keeps the last test
 * email until it passes, and then which sender passed: the address and the mail server. `leavesMissingSince` is set by `status restore` until who left after the backup is taken out:
 * no email goes to subscribers meanwhile.
 */
export const schemaStep2: ISchemaStep = {
  version: 2,
  // The number Preview gets. The Core gate (task 1814) checks it against the release that shipped.
  lastReleaseBefore: '0.5.1',
  statements: [
    `CREATE TABLE template (
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, folder TEXT, name TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  body TEXT NOT NULL, state TEXT NOT NULL, componentIdsJson TEXT NOT NULL, isTold INTEGER NOT NULL DEFAULT 1
)`,
    `CREATE TABLE subscriber (
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, channel TEXT NOT NULL, address TEXT NOT NULL, addressHash TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('unconfirmed','active','quarantined','held')), isWholePage INTEGER NOT NULL,
  linkToken TEXT NOT NULL UNIQUE,        -- the random part of the leave and manage links
  createdAt INTEGER NOT NULL, confirmedAt INTEGER, consentJson TEXT NOT NULL, quarantinedAt INTEGER
)`,
    `CREATE UNIQUE INDEX subscriberByAddress ON subscriber (pageId, channel, addressHash)`,
    `CREATE TABLE subscriberComponent (
  subscriberId TEXT NOT NULL REFERENCES subscriber(id) ON DELETE CASCADE, componentId TEXT NOT NULL REFERENCES component(id),
  PRIMARY KEY (subscriberId, componentId)
)`,
    `CREATE TABLE suppression (
  addressHash TEXT PRIMARY KEY, at INTEGER NOT NULL, reason TEXT NOT NULL,
  recordedAt INTEGER                     -- when backupTo got its note of it; empty until then
)`,
    `CREATE INDEX unrecordedSuppression ON suppression (at) WHERE recordedAt IS NULL`,
    `ALTER TABLE publication ADD COLUMN leavesMissingSince INTEGER`,
    `CREATE TABLE notice (                    -- one thing to tell people. The subject has no key, so deleting it deletes its notices by hand
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL,
  subjectKind TEXT NOT NULL CHECK (subjectKind IN ('incident','component','subscriber','linkedPage')), subjectId TEXT NOT NULL,
  kind TEXT NOT NULL,                    -- update, reminder, postmortem | statusChange | confirm, manage, welcomeTest
  occasion TEXT NOT NULL,                -- the update's id; a reminder's own due time; the change's id
  isByPerson INTEGER NOT NULL, detailJson TEXT NOT NULL, createdAt INTEGER NOT NULL, fannedOutAt INTEGER,
  finishedAt INTEGER, countsJson TEXT, UNIQUE (subjectKind, subjectId, kind, occasion)
)`,
    `CREATE INDEX openNotice ON notice (pageId) WHERE finishedAt IS NULL`,
    `CREATE TABLE delivery (                  -- one person, one notice
  noticeId TEXT NOT NULL REFERENCES notice(id) ON DELETE CASCADE,
  subscriberId TEXT NOT NULL REFERENCES subscriber(id) ON DELETE CASCADE,
  state TEXT NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, dueAt INTEGER NOT NULL, leaseUntil INTEGER, reason TEXT,
  newerNoticeId TEXT REFERENCES notice(id) ON DELETE SET NULL,   -- the newer update this person gets in its place, if any
  PRIMARY KEY (noticeId, subscriberId)
)`,
    `CREATE INDEX deliveryDue ON delivery (noticeId, newerNoticeId, dueAt) WHERE state IN ('waiting','sending')`,
    `CREATE INDEX deliveryByNewer ON delivery (newerNoticeId) WHERE newerNoticeId IS NOT NULL`,
    `CREATE INDEX deliveryBySubscriber ON delivery (subscriberId)`,
    // It works again since then, and only the team has still to be told.
    `ALTER TABLE stoppedPart ADD COLUMN backAt INTEGER`,
    `CREATE TABLE mailPause (channel TEXT PRIMARY KEY, since INTEGER NOT NULL, untilAt INTEGER NOT NULL, reason TEXT NOT NULL, isForAll INTEGER NOT NULL DEFAULT 1)`,
    `CREATE TABLE mailTest (channel TEXT PRIMARY KEY, token TEXT, address TEXT, sender TEXT, sentAt INTEGER, passedSender TEXT, passedAt INTEGER)`,
  ],
};
