-- Миграция v2. Применять ОДИН раз:
-- npx wrangler d1 execute mc-launcher --remote --file=schema-v2.sql

ALTER TABLE players ADD COLUMN skin_blob BLOB;
ALTER TABLE players ADD COLUMN cape_blob BLOB;

CREATE TABLE IF NOT EXISTS secrets (
  uuid TEXT PRIMARY KEY,
  secret TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS catalog (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS catalog_kind_idx ON catalog (kind);
