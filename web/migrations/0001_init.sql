-- Versioned rule sets: a version is immutable once written; edits create a new version.
CREATE TABLE rule_sets (
  version     INTEGER PRIMARY KEY,
  created_at  TEXT NOT NULL,
  rules_json  TEXT NOT NULL
);

CREATE TABLE trades (
  id             TEXT PRIMARY KEY,               -- client-generated UUID (offline-safe)
  mode           TEXT NOT NULL CHECK (mode IN ('LIVE','BACKTEST')),
  pair           TEXT NOT NULL,
  direction      TEXT NOT NULL CHECK (direction IN ('long','short')),
  state          TEXT NOT NULL CHECK (state IN ('DRAFT','TRADEABLE','OPEN','CLOSED','LOGGED')),
  rules_version  INTEGER NOT NULL REFERENCES rule_sets(version),
  entry_ticked   TEXT NOT NULL DEFAULT '[]',     -- JSON array of entry rule ids ticked
  override       INTEGER NOT NULL DEFAULT 0,     -- 1 = taken while NOT TRADEABLE
  broken_rules   TEXT NOT NULL DEFAULT '[]',     -- JSON array of rule ids confirmed broken
  entry_price    REAL,
  sl             REAL,
  tp             REAL,
  risk_pct       REAL,
  opened_at      TEXT,
  exit_price     REAL,
  closed_at      TEXT,
  exit_reason    TEXT,
  exit_ticked    TEXT NOT NULL DEFAULT '[]',     -- JSON array of exit rule ids followed
  result_r       REAL,
  pnl            REAL,
  notes          TEXT,
  screenshot_url TEXT,
  created_at     TEXT NOT NULL,
  updated_at     TEXT NOT NULL,
  logged_at      TEXT,
  deleted_at     TEXT                            -- soft delete; purged after 30 days
);
CREATE INDEX trades_updated ON trades(updated_at);
CREATE INDEX trades_logged  ON trades(mode, logged_at);

-- Notion mirror outbox / status per trade.
CREATE TABLE notion_sync (
  trade_id    TEXT PRIMARY KEY REFERENCES trades(id),
  page_id     TEXT,
  status      TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','synced','failed')),
  attempts    INTEGER NOT NULL DEFAULT 0,
  last_error  TEXT,
  updated_at  TEXT NOT NULL
);

CREATE TABLE settings (
  key         TEXT PRIMARY KEY,
  value       TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);
