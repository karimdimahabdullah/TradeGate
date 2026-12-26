-- Setup, mood and mistake tags on a trade (all optional). `mistakes` is a JSON list of tag names; NULL = none.
ALTER TABLE trades ADD COLUMN setup TEXT;
ALTER TABLE trades ADD COLUMN mood TEXT;
ALTER TABLE trades ADD COLUMN mistakes TEXT;
