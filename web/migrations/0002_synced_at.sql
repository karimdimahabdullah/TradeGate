-- Server receive time: pull cursor for GET /api/trades?since= (immune to client clock skew).
-- updated_at (client time) stays the last-write-wins key.
ALTER TABLE trades ADD COLUMN synced_at TEXT;
CREATE INDEX trades_synced ON trades(synced_at);
