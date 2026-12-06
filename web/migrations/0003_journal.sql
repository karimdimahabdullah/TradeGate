-- Weekly journal: one row per week; the structured document is JSON (validated by src/shared/journal.ts).
CREATE TABLE journal_weeks (
  id          TEXT PRIMARY KEY,          -- client UUID (offline-safe)
  number      INTEGER NOT NULL,          -- the user's own week count
  week_start  TEXT NOT NULL,             -- Monday, YYYY-MM-DD
  doc         TEXT NOT NULL,             -- JSON WeekDoc
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,             -- client time, last-write-wins key
  deleted_at  TEXT,
  synced_at   TEXT                       -- server receive time, pull cursor
);
CREATE INDEX journal_synced ON journal_weeks(synced_at);

-- Screenshots (compressed in the browser). Immutable: a changed picture is a new id.
CREATE TABLE images (
  id          TEXT PRIMARY KEY,          -- client UUID
  week_id     TEXT,                      -- journal week it was added to (informational)
  mime        TEXT NOT NULL,             -- sniffed from the bytes, never from the client
  bytes       BLOB NOT NULL,
  size        INTEGER NOT NULL,
  created_at  TEXT NOT NULL
);
