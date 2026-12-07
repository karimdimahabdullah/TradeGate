-- MT5 positions sent by the TradeGateSync EA, one row per account + position ticket (upserts, so resends never duplicate).
CREATE TABLE mt5_positions (
  id          TEXT PRIMARY KEY,          -- `${login}-${position_id}`
  doc         TEXT NOT NULL,             -- JSON Mt5Position + pair (validated by src/shared/mt5.ts)
  trade_id    TEXT,                      -- matched / attached TradeGate trade
  inbox       TEXT NOT NULL,             -- open | pending | linked | logged | dismissed
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,             -- last-write-wins key (client Inbox actions vs. EA updates)
  synced_at   TEXT                       -- pull cursor
);
CREATE INDEX mt5_synced ON mt5_positions(synced_at);
CREATE INDEX mt5_trade ON mt5_positions(trade_id);
