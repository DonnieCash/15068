-- NK15068 Desk, the second migration: what the AI reader said about an idea in the inbox.
-- The comments in this file hold no semicolon and no quote mark on purpose (see 0001_init.sql).
-- id:     the id of the inbox message the reading belongs to
-- result: the reading as JSON, already settled by src/ai.js (category, ruling, reasons, needs, draft, reply)
-- model:  which model read it
-- at:     when, in milliseconds
-- by:     who asked for the reading
CREATE TABLE readings (
  id TEXT PRIMARY KEY,
  result TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  "by" TEXT NOT NULL
);
