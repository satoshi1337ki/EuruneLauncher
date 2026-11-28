CREATE TABLE IF NOT EXISTS discord_links (
  uuid TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL,
  username TEXT,
  updated_at INTEGER NOT NULL
);
