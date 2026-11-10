import { env } from "cloudflare:workers";
import schema from "../schema.sql?raw";

export const coverHeights = {
  full: "Full",
  half: "Half",
  slim: "Slim",
} as const;
export type CoverHeight = keyof typeof coverHeights;

export interface Brand {
  name: string;
  logo: number; // version stamp of the uploaded logo; 0 = none
  website: string;
  email: string;
  phone: string;
  bg: string;
  accent: string;
  font: string; // a key of `typefaces` in views/layout.tsx
  cover: CoverHeight; // how tall an album's cover photo is
  wmOpacity: number;
  wmPosition: "center" | "corner";
  wmSize: number; // percent of image width
  sender: string; // From address for client emails
}

export const defaultBrand: Brand = {
  name: "",
  logo: 0,
  website: "",
  email: "",
  phone: "",
  bg: "#111111",
  accent: "#c9a26b",
  font: "serif",
  cover: "half",
  wmOpacity: 0.5,
  wmPosition: "corner",
  wmSize: 18,
  sender: "",
};

export interface Auth {
  hash: string;
  secret: string;
}

export interface Client {
  id: string;
  name: string;
  email: string;
  password: string | null;
  created_at: number;
}

export interface Album {
  id: string;
  title: string;
  description: string;
  password: string | null;
  downloads: number; // 0 view only, 1 web size, 2 full resolution
  watermark: number; // 0 none, 1 gallery overlay, 2 burned in at upload
  client_id: string | null;
  cover: string | null;
  created_at: number;
  updated_at: number;
  notified_at: number | null;
}

export interface Photo {
  id: string;
  album_id: string;
  position: number;
  name: string;
  width: number;
  height: number;
  size: number;
  crc: number;
  web_size: number;
  web_crc: number;
  web_type: string;
  color: string;
  exif: string;
  rv: number; // rendition version its files were made with, see renditions.ts
  rev: number; // bumped each time its renditions are rebuilt
}

export const sql = (query: string, ...params: unknown[]) => env.DB.prepare(query).bind(...params);

const missingSchema = (e: Error) => {
  if (e.message.includes("no such table")) return [];
  throw e;
};

export function parseConfig(rows: { k: string; v: string }[]) {
  const map = Object.fromEntries(rows.map((r) => [r.k, JSON.parse(r.v)]));
  const auth = map.auth as Auth | undefined;
  remember(auth);
  return { brand: { ...defaultBrand, ...map.brand } as Brand, auth };
}

/**
 * The signing key, remembered by this isolate for a few minutes after any request reads it, so
 * image requests can check a signature without a D1 round trip. If the admin password changes,
 * another isolate may hold the old key for up to five minutes; signatures made with the new key
 * then fail that isolate's fast check and take the full D1 check, which refreshes it.
 */
let remembered: { secret: string; until: number } | undefined;
export const remember = (auth?: Auth) => {
  if (auth) remembered = { secret: auth.secret, until: Date.now() + 5 * 60_000 };
};
export const signingKey = async () =>
  remembered && remembered.until > Date.now() ? remembered.secret : (await loadConfig()).auth?.secret;

/** Brand + auth in one read. Before first-run setup there is no schema, which is fine. */
export const loadConfig = async () =>
  parseConfig(
    await sql("SELECT k, v FROM kv")
      .all<{ k: string; v: string }>()
      .then((r) => r.results, missingSchema),
  );

export const saveConfig = (key: "brand" | "auth" | "schema", value: Brand | Auth | number) =>
  sql(
    "INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v",
    key,
    JSON.stringify(value),
  ).run();

/**
 * Changes to the schema since the first release, oldest first; never edit or reorder one. Each
 * install records how many it has applied (kv "schema") and the Worker applies the rest on its
 * first request after a deploy, so updating Vignette never needs a manual step. schema.sql
 * always has the latest shape, so new installs start fully migrated.
 */
const migrations = [
  "ALTER TABLE photos ADD COLUMN rv INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE photos ADD COLUMN rev INTEGER NOT NULL DEFAULT 0",
];

let migrated = false;

/**
 * Brings the database up to date, once per isolate: after that it costs nothing. Before
 * first-run setup there is nothing to migrate. Two isolates may race to apply the same step, so
 * a step that has already been applied is not an error.
 */
export async function migrate() {
  if (migrated) return;
  const row = await sql("SELECT v FROM kv WHERE k = 'schema'")
    .first<{ v: string }>()
    .catch((e: Error) => {
      if (e.message.includes("no such table")) return "uninstalled" as const;
      throw e;
    });
  if (row === "uninstalled") return;
  for (let step = row ? Number(row.v) : 0; step < migrations.length; step++)
    await sql(migrations[step]!)
      .run()
      .catch((e: Error) => {
        if (!/duplicate column|already exists/.test(e.message)) throw e;
      });
  if (Number(row?.v ?? 0) < migrations.length) await saveConfig("schema", migrations.length);
  migrated = true;
}

/** Creates the schema and claims the instance. Returns false if it was already claimed. */
export async function install(auth: Auth) {
  await env.DB.batch([
    ...schema
      .replace(/--.*$/gm, "") // comments first: they may contain semicolons
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean)
      .map((s) => env.DB.prepare(s)),
    sql("INSERT INTO kv (k, v) VALUES ('schema', ?) ON CONFLICT DO NOTHING", String(migrations.length)),
  ]);
  const { meta } = await sql(
    "INSERT INTO kv (k, v) VALUES ('auth', ?) ON CONFLICT DO NOTHING",
    JSON.stringify(auth),
  ).run();
  return meta.changes === 1;
}

/** Everything a gallery request needs, in a single round trip to D1. */
export async function loadAlbum(id: string) {
  const [album, client, photos, config] = await env.DB.batch<unknown>([
    sql("SELECT * FROM albums WHERE id = ?", id),
    sql("SELECT c.* FROM clients c JOIN albums a ON a.client_id = c.id WHERE a.id = ?", id),
    sql("SELECT * FROM photos WHERE album_id = ? ORDER BY position", id),
    sql("SELECT k, v FROM kv"),
  ]);
  return {
    album: album!.results[0] as Album | undefined,
    client: client!.results[0] as Client | undefined,
    photos: photos!.results as Photo[],
    ...parseConfig(config!.results as { k: string; v: string }[]),
  };
}

export type AlbumCard = Album & {
  cover_rev: number | null;
  count: number;
  bytes: number;
  color: string | null;
  locked: number;
  client: string | null;
};

/** Album cards with photo counts, newest activity first; optionally just one client's. */
const albumCards = `SELECT a.*, COUNT(p.id) AS count, COALESCE(SUM(p.size), 0) AS bytes,
  (SELECT color FROM photos WHERE id = a.cover) AS color, (SELECT rev FROM photos WHERE id = a.cover) AS cover_rev,
  c.name AS client,
  (a.password IS NOT NULL OR c.password IS NOT NULL) AS locked
  FROM albums a LEFT JOIN photos p ON p.album_id = a.id LEFT JOIN clients c ON c.id = a.client_id`;

export const listAlbums = async () =>
  (await sql(`${albumCards} GROUP BY a.id ORDER BY a.updated_at DESC`).all<AlbumCard>()).results;

/** A client's portal: the client, their albums and the brand, in one round trip. */
export async function loadClient(id: string) {
  const [client, albums, config] = await env.DB.batch<unknown>([
    sql("SELECT * FROM clients WHERE id = ?", id),
    sql(`${albumCards} WHERE a.client_id = ? GROUP BY a.id ORDER BY a.created_at DESC`, id),
    sql("SELECT k, v FROM kv"),
  ]);
  return {
    client: client!.results[0] as Client | undefined,
    albums: albums!.results as AlbumCard[],
    ...parseConfig(config!.results as { k: string; v: string }[]),
  };
}

/** Deletes every R2 object under a prefix, 1000 keys at a time. */
export async function deletePrefix(prefix: string) {
  for (let cursor: string | undefined; ;) {
    const list = await env.BUCKET.list({ prefix, cursor });
    if (list.objects.length) await env.BUCKET.delete(list.objects.map((o) => o.key));
    if (!list.truncated) return;
    cursor = list.cursor;
  }
}

/** What an image request needs to decide access: the album's locks, its cover and the signing key. */
export const imageAccess = (album: string, photo: string) =>
  sql(
    `SELECT a.password AS album_password, a.cover, c.id AS client_id, c.password AS client_password,
     (SELECT v FROM kv WHERE k = 'auth') AS auth
     FROM albums a LEFT JOIN clients c ON c.id = a.client_id
     WHERE a.id = ?1 AND EXISTS (SELECT 1 FROM photos WHERE id = ?2 AND album_id = a.id)`,
    album,
    photo,
  ).first<{
    album_password: string | null;
    cover: string | null;
    client_id: string | null;
    client_password: string | null;
    auth: string | null;
  }>();
