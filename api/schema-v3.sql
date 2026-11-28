-- Миграция v3: манифест сборок мода.
-- npx wrangler d1 execute mc-launcher --remote --file=schema-v3.sql

CREATE TABLE IF NOT EXISTS mods (
  mc TEXT NOT NULL,
  loader TEXT NOT NULL,
  version TEXT NOT NULL,
  url TEXT NOT NULL,
  sha1 TEXT,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (mc, loader)
);
