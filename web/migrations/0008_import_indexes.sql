-- MT5 import reads only the trades a batch can match (state / opened_at), not the whole table (2026-12-15 review).
CREATE INDEX trades_live_state ON trades(mode, state);
CREATE INDEX trades_live_opened ON trades(mode, opened_at);
