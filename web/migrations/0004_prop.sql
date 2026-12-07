-- Prop-firm challenges: one row per challenge; rules + payouts/fees are a JSON doc (validated by src/shared/prop.ts).
CREATE TABLE challenges (
  id          TEXT PRIMARY KEY,          -- client UUID (offline-safe)
  doc         TEXT NOT NULL,             -- JSON Challenge (without timestamps)
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,             -- client time, last-write-wins key
  deleted_at  TEXT,
  synced_at   TEXT                       -- server receive time, pull cursor
);
CREATE INDEX challenges_synced ON challenges(synced_at);

-- The challenge a LIVE trade belongs to (NULL = personal account).
ALTER TABLE trades ADD COLUMN account_id TEXT;
