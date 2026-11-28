CREATE TABLE IF NOT EXISTS players (
  uuid TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  cape TEXT,
  skin TEXT,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS players_updated_idx ON players (updated_at);
