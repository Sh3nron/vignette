-- Vignette installs this itself during first-run setup. Every statement is idempotent.

CREATE TABLE IF NOT EXISTS kv (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL
);

-- A recurring client: one permanent portal link listing all of their albums.
CREATE TABLE IF NOT EXISTS clients (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL DEFAULT '',
  password TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS albums (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  password TEXT,
  downloads INTEGER NOT NULL DEFAULT 2,
  watermark INTEGER NOT NULL DEFAULT 0,
  client_id TEXT REFERENCES clients (id),
  cover TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  notified_at INTEGER
);

CREATE TABLE IF NOT EXISTS photos (
  id TEXT PRIMARY KEY,
  album_id TEXT NOT NULL REFERENCES albums (id) ON DELETE CASCADE,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  width INTEGER NOT NULL,
  height INTEGER NOT NULL,
  size INTEGER NOT NULL,
  crc INTEGER NOT NULL,
  web_size INTEGER NOT NULL,
  web_crc INTEGER NOT NULL,
  web_type TEXT NOT NULL,
  color TEXT NOT NULL,
  exif TEXT NOT NULL DEFAULT '{}',
  hd INTEGER NOT NULL DEFAULT 0 -- has a 3200 px rendition ("h") for high-resolution screens
);

CREATE INDEX IF NOT EXISTS photos_by_album ON photos (album_id, position);

CREATE INDEX IF NOT EXISTS albums_by_client ON albums (client_id);
