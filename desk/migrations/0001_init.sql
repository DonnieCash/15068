-- NK15068 Desk, the D1 schema (specification of 2026-11-30, section 3).
-- All times are integers (milliseconds since 1970, UTC). All ids are text.
-- Four column names are also words of SQL (row, by, key, text), so they are written in double quotes here and in
-- every statement of src/store.js. The names themselves are the plain ones.
-- The comments in this file hold no semicolon and no quote mark on purpose, so that even a simple tool that cuts
-- the file into statements cannot be misled by a comment.

-- Live items, in the column names of the map (site/hub/pulse/README.md, The columns).
-- id:    [a-z0-9][a-z0-9-]{2,79}, made from the kind, the date and a random tail when the owner gives none
-- state: draft or published (only published rows are public)
-- row:   the row as JSON, the columns of the events file of the map, already cleaned by rules.js
-- kind:  copied out of the row for sorting and filtering
-- time:  the time of the row as milliseconds (null when the text could not be read)
CREATE TABLE items (
  id TEXT PRIMARY KEY,
  state TEXT NOT NULL,
  "row" TEXT NOT NULL,
  kind TEXT NOT NULL,
  time INTEGER,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);

-- Ids of rows of the saved site board that the map must not show.
CREATE TABLE hidden (
  id TEXT PRIMARY KEY,
  note TEXT NOT NULL DEFAULT '',
  at INTEGER NOT NULL,
  "by" TEXT NOT NULL
);

-- Sponsor hours and map spots, in the column names of the map (site/hub/market/README.md).
-- id:     the own id of the Desk (not shown). The reference of the buyer is row.ref
-- status: approved, pending, removed, refunded or rejected
-- row:    the row as JSON (type, ref, cell, start, end, name, message, emoji, color, url, note)
CREATE TABLE claims (
  id TEXT PRIMARY KEY,
  status TEXT NOT NULL,
  "row" TEXT NOT NULL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);

-- One row per setting: pay and tip.
CREATE TABLE settings (
  "key" TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated INTEGER NOT NULL,
  updated_by TEXT NOT NULL
);

-- What visitors send through the contact page.
-- kind:  correction, tip, booking or other
-- state: new or done
CREATE TABLE inbox (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  "text" TEXT NOT NULL,
  ref TEXT NOT NULL DEFAULT '',
  item TEXT NOT NULL DEFAULT '',
  contact TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'new',
  created INTEGER NOT NULL
);

-- Who changed what, and when. Never the words of a message of a visitor.
CREATE TABLE audit (
  n INTEGER PRIMARY KEY AUTOINCREMENT,
  at INTEGER NOT NULL,
  who TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT ''
);
