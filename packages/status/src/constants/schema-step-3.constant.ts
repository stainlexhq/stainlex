import type { ISchemaStep } from '../interfaces/i-schema-step.js';

/**
 * Schema step 3: the list of other status pages, the hub (F50, hub design H3.1), word for word, the notes on its columns
 * included.
 *
 * @remarks
 * One text for SQLite and D1, as the steps before it, which it only adds to. Once a release has shipped it, it never changes.
 *
 * What the design says beside a statement: `linkedPage` is content, so every change of it goes through the one rule for
 * writes; `linkedPageRead` is what the reads found, holds no content and so moves no revision.
 */
export const schemaStep3: ISchemaStep = {
  version: 3,
  // The number Preview gets, as step 2: neither has been shipped by a release yet.
  lastReleaseBefore: '0.5.1',
  statements: [
    `CREATE TABLE linkedPage (                -- content: every change goes through the one rule for writes (part 1 §4.2)
  id TEXT PRIMARY KEY, pageId TEXT NOT NULL, name TEXT NOT NULL,
  url TEXT NOT NULL,                     -- https and a host, nothing after it: where readers go and what is read
  groupName TEXT,                        -- a word on the page; not a componentGroup
  position INTEGER NOT NULL, logoKey TEXT,
  isRead INTEGER NOT NULL DEFAULT 1,     -- 0: a link without a state
  createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL
)`,
    `CREATE UNIQUE INDEX linkedPageByUrl ON linkedPage (pageId, url)`,
    `CREATE TABLE linkedPageRead (            -- what the reads found: no content, so it moves no revision
  linkedPageId TEXT PRIMARY KEY REFERENCES linkedPage(id) ON DELETE CASCADE,
  state TEXT, stateSince INTEGER,        -- what the page said last, and when we first read it
  readAt INTEGER, triedAt INTEGER NOT NULL, retryAt INTEGER,    -- the last good read, the last try, not before
  problem TEXT,                          -- why the last try failed, one of our own sentences
  isLiveFileThere INTEGER,               -- whether it serves a stainlex live.json; asked when added, then once a day
  entityTag TEXT, isTold INTEGER NOT NULL DEFAULT 0
)`,
  ],
};
