import { env } from "cloudflare:workers";
import { type Context, Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import {
  accessKey,
  checkPassword,
  checkSession,
  createSession,
  hashPassword,
  randomId,
  randomSecret,
  sign,
  verify,
} from "./auth.ts";
import {
  type Auth,
  type Brand,
  type Client,
  type Photo,
  deletePrefix,
  install,
  listAlbums,
  loadAlbum,
  loadClient,
  loadConfig,
  saveConfig,
  sql,
} from "./db.ts";
import { sendInvite } from "./email.tsx";
import { Albums, AuthPage, ClientEditor, Clients, Editor, Settings } from "./views/admin.tsx";
import { Gallery, Gate, Home, NotFound, Portal } from "./views/public.tsx";
import { planZip, writeZip } from "./zip.ts";

type App = { Variables: { brand: Brand; auth: Auth } };
const app = new Hono<App>();

app.use(
  secureHeaders({
    crossOriginResourcePolicy: false, // the logo and cover photo are embedded in client emails
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      imgSrc: ["'self'", "data:"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      objectSrc: ["'none'"],
      baseUri: ["'none'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
    },
  }),
);

const origin = (c: Context) => new URL(c.req.url).origin;
const field = (form: Record<string, unknown>, key: string) =>
  typeof form[key] === "string" ? form[key].trim() : "";
const flash = (c: Context) => c.req.query("m");
const back = (c: Context, path: string, message: string) =>
  c.redirect(`${path}?m=${encodeURIComponent(message)}`, 303);
const limited = async (key: string) => !(await env.LIMITER.limit({ key })).success;
const ip = (c: Context) => c.req.header("cf-connecting-ip") ?? "local";
const attachment = (name: string) => `attachment; filename*=UTF-8''${encodeURIComponent(name)}`;
const webName = (p: Photo) =>
  p.name.replace(/\.[^.]*$/, "") + (p.web_type === "image/webp" ? ".webp" : ".jpg");

// ——— Public ———

app.get("/", async (c) => c.html(<Home brand={(await loadConfig()).brand} />));

/**
 * A lock is an album ("a") or client portal ("c") password. An album can have both: its own
 * password, and its client's, which opens every album in that client's portal.
 */
type Lock = [kind: "a" | "c", id: string, password: string | null];
const cookieName = ([kind, id]: Lock) => `vg_${kind}_${id}`;
const clientLock = (client?: Client): Lock[] => (client ? [["c", client.id, client.password]] : []);

/** Open when nothing is password-protected, or the visitor holds a valid token for any lock. */
async function opened(c: Context, secret: string, locks: Lock[]) {
  const set = locks.filter((lock) => lock[2]);
  for (const lock of set)
    if (await verify(secret, accessKey(lock[0], lock[1], lock[2]!), getCookie(c, cookieName(lock))))
      return true;
  return set.length === 0;
}

/** Checks a submitted password against each lock and remembers the one it opens. */
async function attempt(
  c: Context,
  secret: string,
  locks: Lock[],
  gate: (error: string) => Response | Promise<Response>,
) {
  if (await limited(`${locks[0]![1]}:${ip(c)}`)) return gate("Too many attempts. Please wait a minute.");
  const submitted = field(await c.req.parseBody(), "password");
  for (const lock of locks) {
    const [kind, id, password] = lock;
    if (!password) continue;
    const token = await sign(secret, accessKey(kind, id, password));
    // Comparing signatures keeps the check constant-time.
    if (!(await verify(secret, accessKey(kind, id, submitted), token))) continue;
    setCookie(c, cookieName(lock), token, {
      path: kind === "a" ? `/a/${id}` : "/",
      httpOnly: true,
      secure: true,
      sameSite: "Lax",
      maxAge: 30 * 86400,
    });
    return c.redirect(c.req.path, 303);
  }
  return gate("That password isn't right.");
}

/** An album, its client, photos and the brand, plus whether this visitor has unlocked it. */
async function visit(c: Context) {
  const data = await loadAlbum(c.req.param("id")!);
  const { album, client, auth } = data;
  const locks: Lock[] = album ? [["a", album.id, album.password], ...clientLock(client)] : [];
  const unlocked = !!album && !!auth && (await opened(c, auth.secret, locks));
  return { ...data, locks, unlocked };
}

app.get("/a/:id", async (c) => {
  const { album, client, photos, brand, unlocked } = await visit(c);
  if (!album) return c.html(<NotFound brand={brand} />, 404);
  if (!unlocked) return c.html(<Gate title={album.title} brand={brand} />, 401);
  return c.html(<Gallery album={album} client={client} photos={photos} brand={brand} origin={origin(c)} />);
});

app.post("/a/:id", async (c) => {
  const { album, brand, auth, locks, unlocked } = await visit(c);
  if (!album || !auth || unlocked) return c.redirect(c.req.path, 303);
  return attempt(c, auth.secret, locks, (error) =>
    c.html(<Gate title={album.title} brand={brand} error={error} />, 401),
  );
});

/** A client's portal: one permanent link listing every album made for them. */
app.get("/c/:id", async (c) => {
  const { client, albums, brand, auth } = await loadClient(c.req.param("id"));
  if (!client || !auth) return c.html(<NotFound brand={brand} />, 404);
  if (!(await opened(c, auth.secret, clientLock(client))))
    return c.html(<Gate title={client.name} brand={brand} />, 401);
  return c.html(<Portal client={client} albums={albums} brand={brand} />);
});

app.post("/c/:id", async (c) => {
  const { client, brand, auth } = await loadClient(c.req.param("id"));
  if (!client || !auth) return c.redirect(c.req.path, 303);
  return attempt(c, auth.secret, clientLock(client), (error) =>
    c.html(<Gate title={client.name} brand={brand} error={error} />, 401),
  );
});

/** The whole album as one ZIP, streamed from R2 with near-zero Worker CPU. */
app.get("/a/:id/download", async (c) => {
  const { album, photos, unlocked } = await visit(c);
  if (!album || !unlocked || !album.downloads || !photos.length) return c.notFound();
  const full = album.downloads === 2;
  const seen = new Map<string, number>();
  const unique = (name: string) => {
    const n = seen.get(name) ?? 0;
    seen.set(name, n + 1);
    return n ? name.replace(/(\.[^.]*)?$/, ` (${n})$1`) : name;
  };
  const plan = planZip(
    photos.map((p) => ({
      name: unique(full ? p.name : webName(p)),
      size: full ? p.size : p.web_size,
      crc: full ? p.crc : p.web_crc,
      open: () => env.BUCKET.get(`a/${album.id}/${p.id}/${full ? "o" : "d"}`).then((o) => o?.body),
    })),
  );
  const { readable, writable } = new FixedLengthStream(plan.length);
  c.executionCtx.waitUntil(writeZip(plan, writable).catch((e) => writable.abort(e)));
  return new Response(readable, {
    headers: { "content-type": "application/zip", "content-disposition": attachment(`${album.title}.zip`) },
  });
});

app.get("/a/:id/p/:photo", async (c) => {
  const { album, photos, unlocked } = await visit(c);
  const photo = photos.find((p) => p.id === c.req.param("photo"));
  if (!album || !unlocked || !album.downloads || !photo) return c.notFound();
  const full = album.downloads === 2;
  const object = await env.BUCKET.get(`a/${album.id}/${photo.id}/${full ? "o" : "d"}`);
  if (!object) return c.notFound();
  return new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "content-disposition": attachment(full ? photo.name : webName(photo)),
    },
  });
});

/**
 * Thumbnails, web-size images and the logo. Their URLs are unguessable and never change, so
 * they are cached at the edge and in the browser forever; R2 is read once per location.
 */
async function serve(c: Context, key: string) {
  const hit = await caches.default.match(c.req.raw);
  if (hit) return new Response(hit.body, hit);
  const object = await env.BUCKET.get(key);
  if (!object) return c.notFound();
  const response = new Response(object.body, {
    headers: {
      "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
      "cache-control": "public, max-age=31536000, immutable",
      etag: object.httpEtag,
    },
  });
  c.executionCtx.waitUntil(caches.default.put(c.req.raw, response.clone()));
  return response;
}

app.get("/i/:album/:photo/:size{[td]}", (c) =>
  serve(c, `a/${c.req.param("album")}/${c.req.param("photo")}/${c.req.param("size")}`),
);
app.get("/logo", (c) => serve(c, "brand/logo"));

// ——— Admin ———

app.use("/admin/*", async (c, next) => {
  const { brand, auth } = await loadConfig();
  c.set("brand", brand);
  if (!auth) return c.req.path === "/admin/setup" ? next() : c.redirect("/admin/setup");
  c.set("auth", auth);
  if (c.req.path === "/admin/setup") return c.redirect("/admin");
  if (c.req.path === "/admin/login" || (await checkSession(auth.secret, getCookie(c, "vg_session"))))
    return next();
  return c.req.method === "GET" ? c.redirect("/admin/login") : c.text("Unauthorized", 401);
});

async function signIn(c: Context, secret: string) {
  setCookie(c, "vg_session", await createSession(secret), {
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    maxAge: 30 * 86400,
  });
  return c.redirect("/admin", 303);
}

app.get("/admin/setup", (c) => c.html(<AuthPage brand={c.get("brand")} setup />));
app.post("/admin/setup", async (c) => {
  const form = await c.req.parseBody();
  const password = field(form, "password");
  const error =
    password.length < 8
      ? "Use at least 8 characters."
      : password !== field(form, "confirm")
        ? "The passwords don't match."
        : "";
  if (error) return c.html(<AuthPage brand={c.get("brand")} setup error={error} />, 400);
  const auth = { hash: await hashPassword(password), secret: randomSecret() };
  return (await install(auth)) ? signIn(c, auth.secret) : c.redirect("/admin/login", 303);
});

app.get("/admin/login", (c) => c.html(<AuthPage brand={c.get("brand")} setup={false} />));
app.post("/admin/login", async (c) => {
  const page = (error: string, status: 401 | 429) =>
    c.html(<AuthPage brand={c.get("brand")} setup={false} error={error} />, status);
  if (await limited(`login:${ip(c)}`)) return page("Too many attempts. Please wait a minute.", 429);
  const password = field(await c.req.parseBody(), "password");
  const { hash, secret } = c.get("auth");
  return (await checkPassword(password, hash)) ? signIn(c, secret) : page("Incorrect password.", 401);
});

app.post("/admin/logout", (c) => {
  deleteCookie(c, "vg_session", { path: "/" });
  return c.redirect("/admin/login", 303);
});

/** Sends a client email and reports the outcome back on the page it came from. */
async function emailed(c: Context, path: string, to: string, send: () => Promise<unknown>) {
  try {
    await send();
    return back(c, path, `Email sent to ${to}.`);
  } catch (error) {
    console.error(error);
    return back(c, path, `Email not sent: ${(error as Error).message}`);
  }
}

app.get("/admin", async (c) =>
  c.html(<Albums brand={c.get("brand")} albums={await listAlbums()} flash={flash(c)} />),
);

app.post("/admin/albums", async (c) => {
  const id = randomId();
  const now = Date.now();
  const form = await c.req.parseBody();
  await sql(
    "INSERT INTO albums (id, title, client_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
    id,
    field(form, "title") || "Untitled album",
    field(form, "client_id") || null,
    now,
    now,
  ).run();
  return c.redirect(`/admin/albums/${id}`, 303);
});

app.get("/admin/albums/:id", async (c) => {
  const [{ album, client, photos, brand }, clients] = await Promise.all([
    loadAlbum(c.req.param("id")),
    sql("SELECT * FROM clients ORDER BY name COLLATE NOCASE").all<Client>(),
  ]);
  if (!album) return c.redirect("/admin");
  return c.html(
    <Editor
      album={album}
      client={client}
      clients={clients.results}
      photos={photos}
      brand={brand}
      origin={origin(c)}
      flash={flash(c)}
    />,
  );
});

app.post("/admin/albums/:id", async (c) => {
  const id = c.req.param("id");
  const form = await c.req.parseBody();
  const choice = (key: string) => Math.min(2, Math.max(0, Math.trunc(Number(form[key])) || 0));
  await sql(
    `UPDATE albums SET title = ?, description = ?, client_id = ?, password = ?,
     downloads = ?, watermark = ?, updated_at = ? WHERE id = ?`,
    field(form, "title") || "Untitled album",
    field(form, "description"),
    field(form, "client_id") || null,
    field(form, "password") || null,
    choice("downloads"),
    choice("watermark"),
    Date.now(),
    id,
  ).run();
  return back(c, `/admin/albums/${id}`, "Changes saved.");
});

app.post("/admin/albums/:id/delete", async (c) => {
  const id = c.req.param("id");
  await deletePrefix(`a/${id}/`);
  await env.DB.batch([
    sql("DELETE FROM photos WHERE album_id = ?", id),
    sql("DELETE FROM albums WHERE id = ?", id),
  ]);
  return back(c, "/admin", "Album deleted.");
});

app.post("/admin/albums/:id/notify", async (c) => {
  const { album, client, brand } = await loadAlbum(c.req.param("id"));
  if (!album) return c.redirect("/admin");
  const path = `/admin/albums/${album.id}`;
  if (!client?.email || !brand.sender)
    return back(c, path, "Choose a client with an email address and set a sender address first.");
  const form = await c.req.parseBody();
  const o = origin(c);
  const from = brand.name || "Your photographer";
  const updated = album.notified_at !== null;
  return emailed(c, path, client.email, async () => {
    await sendInvite({
      client,
      brand,
      subject: updated ? `New photos in “${album.title}”` : `Your gallery “${album.title}” is ready`,
      title: album.title,
      message: updated
        ? `${from} has added new photos to your gallery.`
        : `${from} has shared a private gallery with you. Your photos are ready to view.`,
      link: `${o}/a/${album.id}`,
      button: "View your gallery",
      password: form.include_password === "on" ? (album.password ?? client.password) : null,
      cover: album.cover ? `${o}/i/${album.id}/${album.cover}/d` : undefined,
      portal: `${o}/c/${client.id}`,
    });
    await sql("UPDATE albums SET notified_at = ? WHERE id = ?", Date.now(), album.id).run();
  });
});

app.get("/admin/clients", async (c) => {
  const { results } = await sql(
    `SELECT c.*, COUNT(a.id) AS count,
     (SELECT l.id || '/' || l.cover FROM albums l WHERE l.client_id = c.id AND l.cover IS NOT NULL
      ORDER BY l.created_at DESC LIMIT 1) AS cover
     FROM clients c LEFT JOIN albums a ON a.client_id = c.id GROUP BY c.id ORDER BY c.name COLLATE NOCASE`,
  ).all<Client & { count: number; cover: string | null }>();
  return c.html(<Clients brand={c.get("brand")} clients={results} flash={flash(c)} />);
});

app.post("/admin/clients", async (c) => {
  const id = randomId();
  const name = field(await c.req.parseBody(), "name") || "New client";
  await sql("INSERT INTO clients (id, name, created_at) VALUES (?, ?, ?)", id, name, Date.now()).run();
  return c.redirect(`/admin/clients/${id}`, 303);
});

app.get("/admin/clients/:id", async (c) => {
  const { client, albums, brand } = await loadClient(c.req.param("id"));
  if (!client) return c.redirect("/admin/clients");
  return c.html(
    <ClientEditor client={client} albums={albums} brand={brand} origin={origin(c)} flash={flash(c)} />,
  );
});

app.post("/admin/clients/:id", async (c) => {
  const id = c.req.param("id");
  const form = await c.req.parseBody();
  await sql(
    "UPDATE clients SET name = ?, email = ?, password = ? WHERE id = ?",
    field(form, "name") || "New client",
    field(form, "email"),
    field(form, "password") || null,
    id,
  ).run();
  return back(c, `/admin/clients/${id}`, "Changes saved.");
});

app.post("/admin/clients/:id/delete", async (c) => {
  const id = c.req.param("id");
  await env.DB.batch([
    sql("UPDATE albums SET client_id = NULL WHERE client_id = ?", id),
    sql("DELETE FROM clients WHERE id = ?", id),
  ]);
  return back(c, "/admin/clients", "Client removed. Their albums were kept.");
});

app.post("/admin/clients/:id/notify", async (c) => {
  const { client, albums, brand } = await loadClient(c.req.param("id"));
  if (!client) return c.redirect("/admin/clients");
  const path = `/admin/clients/${client.id}`;
  if (!client.email || !brand.sender)
    return back(c, path, "Add the client's email and a sender address first.");
  const form = await c.req.parseBody();
  const o = origin(c);
  const from = brand.name || "Your photographer";
  const latest = albums.find((a) => a.cover);
  return emailed(c, path, client.email, () =>
    sendInvite({
      client,
      brand,
      subject: `Your galleries from ${from}`,
      title: "Your galleries",
      message: `${from} has made you a private home for all of your photos. Every new shoot will appear here too.`,
      link: `${o}/c/${client.id}`,
      button: "View your galleries",
      password: form.include_password === "on" ? client.password : null,
      cover: latest ? `${o}/i/${latest.id}/${latest.cover}/d` : undefined,
    }),
  );
});

app.post("/admin/albums/:id/cover", async (c) => {
  const id = c.req.param("id");
  const photo = field(await c.req.parseBody(), "photo");
  await sql("UPDATE albums SET cover = ? WHERE id = ?", photo, id).run();
  return back(c, `/admin/albums/${id}`, "Cover photo updated.");
});

app.post("/admin/albums/:id/photos/delete", async (c) => {
  const id = c.req.param("id");
  const photo = field(await c.req.parseBody(), "photo");
  await env.BUCKET.delete(["o", "d", "t"].map((kind) => `a/${id}/${photo}/${kind}`));
  await env.DB.batch([
    sql("DELETE FROM photos WHERE id = ? AND album_id = ?", photo, id),
    sql(
      `UPDATE albums SET updated_at = ?1, cover = CASE WHEN cover = ?2
       THEN (SELECT id FROM photos WHERE album_id = ?3 ORDER BY position LIMIT 1) ELSE cover END WHERE id = ?3`,
      Date.now(),
      photo,
      id,
    ),
  ]);
  return back(c, `/admin/albums/${id}`, "Photo deleted.");
});

/** Uploads stream straight into R2: original (o), web-size (d) and thumbnail (t). */
app.put("/admin/albums/:id/photos/:photo{[a-f0-9]{32}}/:kind{[odt]}", async (c) => {
  const { id, photo, kind } = c.req.param();
  await env.BUCKET.put(`a/${id}/${photo}/${kind}`, c.req.raw.body, {
    httpMetadata: { contentType: c.req.header("content-type") },
  });
  return c.body(null, 204);
});

app.post("/admin/albums/:id/photos/:photo{[a-f0-9]{32}}", async (c) => {
  const { id, photo } = c.req.param();
  const m = await c.req.json<Omit<Photo, "id" | "album_id" | "exif"> & { exif: object }>();
  await env.DB.batch([
    sql(
      `INSERT INTO photos (id, album_id, position, name, width, height, size, crc, web_size, web_crc, web_type, color, exif)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      photo,
      id,
      m.position,
      m.name,
      m.width,
      m.height,
      m.size,
      m.crc,
      m.web_size,
      m.web_crc,
      m.web_type,
      m.color,
      JSON.stringify(m.exif),
    ),
    sql("UPDATE albums SET updated_at = ?, cover = COALESCE(cover, ?) WHERE id = ?", Date.now(), photo, id),
  ]);
  return c.body(null, 204);
});

app.get("/admin/settings", (c) => c.html(<Settings brand={c.get("brand")} flash={flash(c)} />));

app.post("/admin/settings", async (c) => {
  const form = await c.req.parseBody();
  const old = c.get("brand");
  const color = (key: "bg" | "accent") =>
    /^#[0-9a-f]{6}$/i.test(field(form, key)) ? field(form, key) : old[key];
  const number = (key: "wmSize" | "wmOpacity", min: number, max: number) =>
    Math.min(max, Math.max(min, Number(form[key]) || old[key]));
  const website = field(form, "website");
  const brand: Brand = {
    name: field(form, "name"),
    logo: old.logo,
    website: !website || /^https?:\/\//i.test(website) ? website : `https://${website}`,
    email: field(form, "email"),
    phone: field(form, "phone"),
    bg: color("bg"),
    accent: color("accent"),
    font: form.font === "sans" ? "sans" : "serif",
    wmPosition: form.wmPosition === "center" ? "center" : "corner",
    wmSize: number("wmSize", 5, 80),
    wmOpacity: number("wmOpacity", 0.1, 1),
    sender: field(form, "sender"),
  };
  const logo = form.logo;
  if (logo instanceof File && logo.size) {
    if (!/^image\/(png|jpeg|webp|svg\+xml)$/.test(logo.type) || logo.size > 2e6)
      return back(c, "/admin/settings", "The logo must be a PNG, JPEG, WebP or SVG under 2 MB.");
    await env.BUCKET.put("brand/logo", logo, { httpMetadata: { contentType: logo.type } });
    brand.logo = Date.now();
  } else if (form.remove_logo) {
    await env.BUCKET.delete("brand/logo");
    brand.logo = 0;
  }
  await saveConfig("brand", brand);
  return back(c, "/admin/settings", "Settings saved.");
});

app.post("/admin/password", async (c) => {
  const form = await c.req.parseBody();
  const password = field(form, "password");
  if (!(await checkPassword(field(form, "current"), c.get("auth").hash)))
    return back(c, "/admin/settings", "Your current password is incorrect.");
  if (password.length < 8) return back(c, "/admin/settings", "Use at least 8 characters.");
  const auth = { hash: await hashPassword(password), secret: randomSecret() };
  await saveConfig("auth", auth);
  return signIn(c, auth.secret);
});

app.notFound(async (c) => c.html(<NotFound brand={(await loadConfig()).brand} />, 404));

export default app;
