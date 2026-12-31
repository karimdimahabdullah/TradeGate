-- Promises the user locked themselves to (src/shared/pledge.ts). Rows are only ever added: no route changes or deletes one.
CREATE TABLE promises (
  id          TEXT PRIMARY KEY,          -- UUID made by the browser, so pressing Lock again after a lost answer adds nothing
  kind        TEXT NOT NULL,             -- pairs | hours | daily | rules | own
  doc         TEXT NOT NULL,             -- JSON PledgeDoc
  starts_at   TEXT NOT NULL,             -- server time
  ends_at     TEXT NOT NULL
);
