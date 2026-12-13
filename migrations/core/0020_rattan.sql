CREATE TABLE rattan_revisions (
  revision INTEGER PRIMARY KEY CHECK (revision > 0),
  actor TEXT NOT NULL,
  operation TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  body TEXT NOT NULL CHECK (json_valid(body))
);
