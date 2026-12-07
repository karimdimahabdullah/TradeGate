-- Alerts (bell + Web Push). A trade with an unread note shows as "New" until you open it. Synced to every device.
CREATE TABLE notifications (
  id          TEXT PRIMARY KEY,          -- `${kind}:${trade id | mt5 position id}` (deterministic: resends never duplicate)
  doc         TEXT NOT NULL,             -- JSON Note (src/shared/notify.ts) without id / read_at / updated_at
  trade_id    TEXT,
  read_at     TEXT,                      -- null = not seen yet
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL,             -- last-write-wins key
  synced_at   TEXT                       -- pull cursor
);
CREATE INDEX notifications_synced ON notifications(synced_at);
CREATE INDEX notifications_trade ON notifications(trade_id);

-- Devices that turned alerts on (Web Push subscriptions; payload-free, so the keys are not needed).
CREATE TABLE push_subs (
  endpoint    TEXT PRIMARY KEY,
  device      TEXT NOT NULL,             -- the app's per-device id (skips the device that caused an alert)
  created_at  TEXT NOT NULL
);
