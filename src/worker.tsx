import { env } from "cloudflare:workers";
import { type Context, Hono } from "hono";
import { deleteCookie, generateCookie, getCookie, setCookie } from "hono/cookie";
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
  type CoverHeight,
  type Photo,
  coverHeights,
  deletePrefix,
  imageAccess,
  install,
  listAlbums,
  loadAlbum,
  loadClient,
  loadConfig,
  migrate,
  remember,
  saveConfig,
  signingKey,
  sql,
} from "./db.ts";
import { diagnose, report } from "./diagnostics.ts";
import { emailError, isEmail, sendInvite, sendTest } from "./email.tsx";
import {
  Albums,
  AuthPage,
  ClientEditor,
  Clients,
  Diagnostics,
  Editor,
  Settings,
  Welcome,
} from "./views/admin.tsx";
import {
  cloudBlocker,
  freeOps,
  opsFor,
  opsKey,
  type Rebuildable,
  type RebuildPlan,
  rebuildOnCloudflare,
} from "./rebuild.ts";
import { renditions } from "./renditions.ts";
import { imageUrl, typefaces, watermarkFor } from "./views/layout.tsx";
import { Gallery, Gate, Home, NotFound, Portal } from "./views/public.tsx";
import { checkForUpdates } from "./version.ts";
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

// Applies any pending schema migrations on each isolate's first request after a deploy.
app.use(async (_, next) => {
  await migrate();
  await next();
});

const origin = (c: Context) => new URL(c.req.url).origin;
const field = (form: Record<string, unknown>, key: string) =>
  typeof form[key] === "string" ? form[key].trim() : "";
const flash = (c: Context) => {
  const text = c.req.query("m");
  return text ? { text, error: c.req.query("e") === "1" } : undefined;
};
/** Redirects with a flash message; `hash` lands on (and opens) the part of the page it's about. */
const back = (c: Context, path: string, message: string, error = false, hash = "") =>
  c.redirect(`${path}?m=${encodeURIComponent(message)}${error ? "&e=1" : ""}${hash && `#${hash}`}`, 303);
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
  const { album, client, photos, brand, auth, unlocked } = await visit(c);
  if (!album) return c.html(<NotFound brand={brand} />, 404);
  if (!unlocked) return c.html(<Gate title={album.title} brand={brand} />, 401);
  c.header("set-cookie", await passCookie(auth!.secret, album.id), { append: true });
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
 * Serves from the edge cache, filling it on a miss. Callers check access first: the cache is a
 * store behind the Worker, keyed by URLs nothing routes to, so it is never reachable on its own.
 * The cached copy is public so the cache keeps it; `cacheControl` is what the browser is told.
 */
async function edge(c: Context, key: string, cacheControl: string, load: () => Promise<Response | null>) {
  const request = new Request(key);
  let response = await caches.default.match(request);
  if (!response) {
    const loaded = await load();
    if (!loaded) return c.body(null, 404);
    response = new Response(loaded.body, loaded);
    response.headers.set("cache-control", "public, max-age=31536000, immutable");
    c.executionCtx.waitUntil(caches.default.put(request, response.clone()));
  }
  response = new Response(response.body, response);
  response.headers.set("cache-control", cacheControl);
  return response;
}

/** An R2 object as a response, or null when it doesn't exist. */
const fromR2 = async (key: string) => {
  const object = await env.BUCKET.get(key);
  return (
    object &&
    new Response(object.body, {
      headers: {
        "content-type": object.httpMetadata?.contentType ?? "application/octet-stream",
        etag: object.httpEtag,
      },
    })
  );
};

const forever = "max-age=31536000, immutable";
const imageCacheKey = (c: Context, album: string, photo: string, size: string, rev: number) =>
  `${origin(c)}/__cache/a/${album}/${photo}/${size}${rev ? `.${rev}` : ""}`;

/** Signs a single photo's URL for clients' email apps, which fetch images without cookies. */
const coverKey = (album: string, photo: string) => `cover.${album}.${photo}`;
const coverUrl = async (c: Context, secret: string, album: string, photo: string, rev?: number | null) => {
  const url = new URL(imageUrl(album, photo, "d", rev), origin(c));
  url.searchParams.set("s", await sign(secret, coverKey(album, photo)));
  return url.href;
};

/**
 * An image pass: a short-lived cookie, set whenever someone opens an album, that lets its images
 * be checked with a signature alone, without reading the album's passwords from D1 for every
 * thumbnail. It expires after an hour, so changing a password stops image access by then at the
 * latest; until it expires the visitor can only load images, never open the album page itself.
 */
const passName = (album: string) => `vg_p_${album}`;
const passHours = 1;
/** The Set-Cookie value for a fresh pass, attached directly because images are raw Responses. */
async function passCookie(secret: string, album: string) {
  const expires = Date.now() + passHours * 3600_000;
  return generateCookie(passName(album), `${expires}.${await sign(secret, `pass.${album}.${expires}`)}`, {
    path: `/a/${album}`,
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    maxAge: passHours * 3600,
  });
}
async function checkPass(secret: string, album: string, pass = "") {
  const [expires = "", signature] = pass.split(".", 2);
  return Number(expires) > Date.now() && (await verify(secret, `pass.${album}.${expires}`, signature));
}

/**
 * Album images. The fast path needs no D1 read: an image pass, the admin session or a signed
 * email cover, all checked against the isolate's remembered signing key. Anything else, such as
 * an image address pasted into another browser, takes the full check: the same unlock cookie as
 * the album page, or the cover thumbnail of an open client portal. A visitor who passes it as
 * the album's own visitor gets a fresh pass, so their next images take the fast path again.
 */
app.get("/a/:id/i/:photo/:size{[tdh]}", async (c) => {
  const { id, photo, size } = c.req.param();
  const serveImage = () =>
    edge(c, imageCacheKey(c, id, photo, size, Number(c.req.query("v")) || 0), `private, ${forever}`, () =>
      fromR2(`a/${id}/${photo}/${size}`),
    );
  const key = await signingKey();
  if (
    key &&
    ((await checkPass(key, id, getCookie(c, passName(id)))) ||
      (await verify(key, coverKey(id, photo), c.req.query("s"))) ||
      (await checkSession(key, getCookie(c, "vg_session"))))
  )
    return serveImage();

  const row = await imageAccess(id, photo);
  if (!row?.auth) return c.body(null, 404);
  const auth = JSON.parse(row.auth) as Auth;
  remember(auth);
  const locks: Lock[] = [["a", id, row.album_password]];
  if (row.client_id) locks.push(["c", row.client_id, row.client_password]);
  if (await opened(c, auth.secret, locks)) {
    const response = await serveImage();
    response.headers.append("set-cookie", await passCookie(auth.secret, id));
    return response;
  }
  if (
    // Not the album's visitor: still allowed the admin, a signed cover, or an open portal's cover.
    !(size === "t" && photo === row.cover && !!row.client_id && !row.client_password) &&
    !(await verify(auth.secret, coverKey(id, photo), c.req.query("s"))) &&
    !(await checkSession(auth.secret, getCookie(c, "vg_session")))
  )
    return c.body(null, 404);
  return serveImage();
});

/** Image links from before images moved under their album, as in emails already sent. */
app.get("/i/:album/:photo/:size{[td]}", (c) => {
  const { album, photo, size } = c.req.param();
  return c.redirect(imageUrl(album, photo, size as "t" | "d") + new URL(c.req.url).search, 301);
});

app.get("/logo", (c) => edge(c, c.req.url, `public, ${forever}`, () => fromR2("brand/logo")));

/**
 * Google Fonts, served from this domain (what Cloudflare Fonts does, without a dashboard switch).
 * Only the typefaces offered in Settings are fetched, so this is not an open proxy. A fixed modern
 * browser user agent makes Google return WOFF2, which every current browser supports.
 */
const fontAgent =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";

app.get("/fonts/:file{[a-z]+\\.css}", async (c) => {
  const key = c.req.param("file").replace(/\.css$/, "");
  const face = Object.hasOwn(typefaces, key) ? typefaces[key] : undefined;
  if (!face?.google) return c.body(null, 404);
  const family = face.google.replaceAll(" ", "+");
  return edge(c, c.req.url, "public, max-age=86400", async () => {
    const res = await fetch(`https://fonts.googleapis.com/css2?family=${family}&display=swap`, {
      headers: { "user-agent": fontAgent },
    });
    if (!res.ok) return null;
    const css = (await res.text()).replaceAll("https://fonts.gstatic.com/", "/fonts/g/");
    return new Response(css, { headers: { "content-type": "text/css; charset=utf-8" } });
  });
});

app.get("/fonts/g/*", async (c) => {
  const path = c.req.path.slice("/fonts/g/".length);
  if (!/^s\/[a-z0-9]+\/v\d+\/[\w-]+\.woff2$/.test(path)) return c.body(null, 404);
  return edge(c, c.req.url, `public, ${forever}`, async () => {
    const res = await fetch(`https://fonts.gstatic.com/${path}`);
    return res.ok ? new Response(res.body, { headers: { "content-type": "font/woff2" } }) : null;
  });
});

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

async function signIn(c: Context, secret: string, to = "/admin") {
  setCookie(c, "vg_session", await createSession(secret), {
    path: "/",
    httpOnly: true,
    secure: true,
    sameSite: "Lax",
    maxAge: 30 * 86400,
  });
  return c.redirect(to, 303);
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
  return (await install(auth)) ? signIn(c, auth.secret, "/admin/welcome") : c.redirect("/admin/login", 303);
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
    const { code, message, fix } = emailError(error);
    const reason = fix ?? message + (code ? ` (${code})` : "");
    return back(
      c,
      path,
      `Email not sent. ${reason} Settings → Diagnostics can test your email setup.`,
      true,
      "share",
    );
  }
}

/** Saves an email address the admin typed while sending, onto the client it was for. */
async function saveEmail(client: Client, email: string) {
  if (!email || email === client.email) return true;
  if (!isEmail(email)) return false;
  await sql("UPDATE clients SET email = ? WHERE id = ?", email, client.id).run();
  client.email = email;
  return true;
}

/** How many photos were made by an older rendition version and could be rebuilt. */
const outdated = async () =>
  (await sql("SELECT COUNT(*) AS n FROM photos WHERE rv < ?", renditions.version).first<{ n: number }>())
    ?.n ?? 0;

/** What rebuilding the outdated photos would take, split between Cloudflare and the browser. */
async function rebuildPlan(): Promise<RebuildPlan> {
  const [photos, used] = await Promise.all([toRebuild(), opsUsed()]);
  const cloud = photos.filter((p) => !cloudBlocker(p));
  const browser = photos.filter((p) => cloudBlocker(p));
  return {
    total: photos.length,
    binding: !!(env as Partial<Env>).IMAGES,
    cloud: cloud.length,
    ops: cloud.reduce((n, p) => n + opsFor(p), 0),
    used,
    free: freeOps,
    browser: browser.length,
    bytes: browser.reduce((n, p) => n + p.size, 0),
  };
}

app.get("/admin", async (c) => {
  const [albums, count] = await Promise.all([listAlbums(), outdated()]);
  return c.html(<Albums brand={c.get("brand")} albums={albums} outdated={count} flash={flash(c)} />);
});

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

/**
 * Drops deleted photos from this location's edge cache. Other locations keep their copies until
 * evicted, but only for visitors who still hold a valid pass for the album.
 */
const forget = (c: Context, album: string, photos: { id: string; rev: number }[]) =>
  c.executionCtx.waitUntil(
    Promise.all(
      photos.flatMap((photo) =>
        ["t", "d", "h"].map((size) =>
          caches.default.delete(new Request(imageCacheKey(c, album, photo.id, size, photo.rev))),
        ),
      ),
    ),
  );

app.post("/admin/albums/:id/delete", async (c) => {
  const id = c.req.param("id");
  const { results } = await sql("SELECT id, rev FROM photos WHERE album_id = ?", id).all<{
    id: string;
    rev: number;
  }>();
  forget(c, id, results);
  await deletePrefix(`a/${id}/`);
  await env.DB.batch([
    sql("DELETE FROM photos WHERE album_id = ?", id),
    sql("DELETE FROM albums WHERE id = ?", id),
  ]);
  return back(c, "/admin", "Album deleted.");
});

/**
 * Emails an album to a client: the album's own client, another existing client, or a new one
 * created on the spot. Sending to someone makes them the album's client, so it appears in their
 * portal, which the email links to.
 */
app.post("/admin/albums/:id/notify", async (c) => {
  const loaded = await loadAlbum(c.req.param("id"));
  const { album, brand, auth } = loaded;
  if (!album || !auth) return c.redirect("/admin");
  const path = `/admin/albums/${album.id}`;
  if (!isEmail(brand.sender))
    return back(c, path, "Set a sender address in Settings → Email first.", true, "share");
  const form = await c.req.parseBody();
  const choice = field(form, "client") || album.client_id || "new";
  const email = field(form, "email");
  let client = loaded.client;
  if (choice === "new") {
    if (!isEmail(email)) return back(c, path, "Enter the new client's email address.", true, "share");
    client = {
      id: randomId(),
      name: field(form, "name") || email.split("@")[0]!,
      email,
      password: null,
      created_at: Date.now(),
    };
    await sql(
      "INSERT INTO clients (id, name, email, created_at) VALUES (?, ?, ?, ?)",
      client.id,
      client.name,
      client.email,
      client.created_at,
    ).run();
  } else if (choice !== client?.id) {
    client = (await sql("SELECT * FROM clients WHERE id = ?", choice).first<Client>()) ?? undefined;
  }
  if (!client) return back(c, path, "That client no longer exists.", true, "share");
  if (!(await saveEmail(client, email)))
    return back(c, path, `“${email}” isn't a valid email address.`, true, "share");
  if (!client.email) return back(c, path, `Add ${client.name}'s email address to send it.`, true, "share");
  if (client.id !== album.client_id)
    await sql("UPDATE albums SET client_id = ? WHERE id = ?", client.id, album.id).run();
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
      cover: album.cover
        ? await coverUrl(
            c,
            auth.secret,
            album.id,
            album.cover,
            loaded.photos.find((p) => p.id === album.cover)?.rev,
          )
        : undefined,
      portal: `${o}/c/${client.id}`,
    });
    await sql("UPDATE albums SET notified_at = ? WHERE id = ?", Date.now(), album.id).run();
  });
});

app.get("/admin/clients", async (c) => {
  const { results } = await sql(
    `SELECT c.*, COUNT(a.id) AS count,
     (SELECT l.id || '/' || l.cover || '/' || (SELECT rev FROM photos WHERE id = l.cover)
      FROM albums l WHERE l.client_id = c.id AND l.cover IS NOT NULL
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
  const { client, albums, brand, auth } = await loadClient(c.req.param("id"));
  if (!client || !auth) return c.redirect("/admin/clients");
  const path = `/admin/clients/${client.id}`;
  if (!isEmail(brand.sender))
    return back(c, path, "Set a sender address in Settings → Email first.", true, "share");
  const form = await c.req.parseBody();
  const email = field(form, "email");
  if (!(await saveEmail(client, email)))
    return back(c, path, `“${email}” isn't a valid email address.`, true, "share");
  if (!client.email) return back(c, path, `Add ${client.name}'s email address to send it.`, true, "share");
  const o = origin(c);
  const from = brand.name || "Your photographer";
  const latest = albums.find((a) => a.cover);
  const cover = latest
    ? await coverUrl(c, auth.secret, latest.id, latest.cover!, latest.cover_rev)
    : undefined;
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
      cover,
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
  const row = await sql("SELECT rev FROM photos WHERE id = ? AND album_id = ?", photo, id).first<{
    rev: number;
  }>();
  if (row) forget(c, id, [{ id: photo, rev: row.rev }]);
  await env.BUCKET.delete(["o", "d", "t", "h"].map((kind) => `a/${id}/${photo}/${kind}`));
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

/**
 * Uploads stream straight into R2: original (o), web-size (d), thumbnail (t) and, for photos
 * larger than the web size, a high-resolution rendition (h) for big high-DPI screens.
 */
app.put("/admin/albums/:id/photos/:photo{[a-f0-9]{32}}/:kind{[odth]}", async (c) => {
  const { id, photo, kind } = c.req.param();
  await env.BUCKET.put(`a/${id}/${photo}/${kind}`, c.req.raw.body, {
    httpMetadata: { contentType: c.req.header("content-type") },
  });
  return c.body(null, 204);
});

app.post("/admin/albums/:id/photos/:photo{[a-f0-9]{32}}", async (c) => {
  const { id, photo } = c.req.param();
  const m = await c.req.json<Omit<Photo, "id" | "album_id" | "exif" | "rv" | "rev"> & { exif: object }>();
  await env.DB.batch([
    sql(
      `INSERT INTO photos (id, album_id, position, name, width, height, size, crc, web_size, web_crc, web_type, color, exif, rv)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
      renditions.version,
    ),
    sql("UPDATE albums SET updated_at = ?, cover = COALESCE(cover, ?) WHERE id = ?", Date.now(), photo, id),
  ]);
  return c.body(null, 204);
});

/**
 * Photos to rebuild: every photo made by an older rendition version, or every photo in one
 * album. Each comes with its album's watermark choice and whether Cloudflare can rebuild it.
 */
const toRebuild = async (album?: string) =>
  (
    await sql(
      `SELECT p.id, p.album_id, p.name, p.width, p.height, p.size, a.watermark FROM photos p
       JOIN albums a ON a.id = p.album_id WHERE ${album ? "p.album_id = ?" : "p.rv < ?"}
       ORDER BY p.album_id, p.position`,
      album ?? renditions.version,
    ).all<Rebuildable & { name: string }>()
  ).results;

/** Image operations Vignette has used this calendar month. */
const opsUsed = async () =>
  Number((await sql("SELECT v FROM kv WHERE k = ?", opsKey()).first<{ v: string }>())?.v ?? 0);

app.get("/admin/renditions", async (c) => {
  const brand = c.get("brand");
  const photos = await toRebuild(c.req.query("album"));
  return c.json({
    watermark: watermarkFor(brand),
    photos: photos.map((p) => ({
      id: p.id,
      album: p.album_id,
      name: p.name,
      watermark: p.watermark === 2,
      cloud: !cloudBlocker(p),
    })),
  });
});

/** Saves a rebuild's results. A new `rev` changes the photo's image URLs, so caches refresh. */
const recordRebuild = (album: string, photo: string, m: Pick<Photo, "web_size" | "web_crc" | "web_type">) =>
  sql(
    `UPDATE photos SET web_size = ?, web_crc = ?, web_type = ?, rv = ?, rev = rev + 1
     WHERE id = ? AND album_id = ?`,
    m.web_size,
    m.web_crc,
    m.web_type,
    renditions.version,
    photo,
    album,
  );

/**
 * Rebuilds one photo on Cloudflare. A 409 tells the browser to do this photo itself, and with
 * "quota" or "unavailable", to stop asking Cloudflare for the rest.
 */
app.post("/admin/albums/:id/photos/:photo{[a-f0-9]{32}}/rebuild", async (c) => {
  const { id, photo } = c.req.param();
  const row = await sql(
    `SELECT p.id, p.album_id, p.width, p.height, p.size, a.watermark FROM photos p
     JOIN albums a ON a.id = p.album_id WHERE p.id = ? AND p.album_id = ?`,
    photo,
    id,
  ).first<Rebuildable>();
  if (!row) return c.body(null, 404);
  const blocker = cloudBlocker(row);
  if (blocker) return c.json({ fallback: blocker }, 409);
  try {
    const result = await rebuildOnCloudflare(row);
    await env.DB.batch([
      recordRebuild(id, photo, result),
      sql(
        `INSERT INTO kv (k, v) VALUES (?, ?)
         ON CONFLICT (k) DO UPDATE SET v = CAST(v AS INTEGER) + CAST(excluded.v AS INTEGER)`,
        opsKey(),
        String(result.ops),
      ),
    ]);
    return c.body(null, 204);
  } catch (error) {
    console.error(error);
    const { code, message } = error as { code?: number; message?: string };
    // 9422: this month's free operations are used up (Free plan). 9432: the account's Images
    // billing doesn't include the binding. Anything else may be particular to this photo.
    const fallback = code === 9422 ? "quota" : code === 9432 ? "unavailable" : "error";
    return c.json({ fallback, message }, 409);
  }
});

/** The original, for rebuilding renditions from. */
app.get("/admin/albums/:id/photos/:photo{[a-f0-9]{32}}/o", async (c) => {
  const object = await env.BUCKET.get(`a/${c.req.param("id")}/${c.req.param("photo")}/o`);
  if (!object) return c.body(null, 404);
  return new Response(object.body, {
    headers: { "content-type": object.httpMetadata?.contentType ?? "application/octet-stream" },
  });
});

/** Records renditions the browser rebuilt and uploaded. */
app.post("/admin/albums/:id/photos/:photo{[a-f0-9]{32}}/rebuilt", async (c) => {
  const { id, photo } = c.req.param();
  await recordRebuild(id, photo, await c.req.json<Pick<Photo, "web_size" | "web_crc" | "web_type">>()).run();
  return c.body(null, 204);
});

app.get("/admin/settings", async (c) =>
  c.html(<Settings brand={c.get("brand")} plan={await rebuildPlan()} flash={flash(c)} />),
);

/** Settings → Diagnostics runs every check as it opens; posting an address also sends a test email. */
async function diagnostics(c: Context<App>, testTo?: string) {
  const brand = c.get("brand");
  const [checks, updates] = await Promise.all([
    diagnose({ origin: origin(c), brand, testTo }),
    checkForUpdates(),
  ]);
  return c.html(
    <Diagnostics
      brand={brand}
      checks={checks}
      report={report(checks, origin(c))}
      updates={updates}
      testTo={testTo}
      flash={flash(c)}
    />,
  );
}

app.get("/admin/settings/diagnostics", (c) => diagnostics(c));
app.post("/admin/settings/diagnostics", async (c) => diagnostics(c, field(await c.req.parseBody(), "to")));

/** Step two of first-run setup: who client emails come from, proven with a test email. */
app.get("/admin/welcome", (c) => c.html(<Welcome brand={c.get("brand")} />));
app.post("/admin/welcome", async (c) => {
  const form = await c.req.parseBody();
  const brand: Brand = {
    ...c.get("brand"),
    name: field(form, "name"),
    sender: field(form, "sender"),
    email: field(form, "email"),
  };
  const page = (result: Parameters<typeof Welcome>[0]["result"]) =>
    c.html(<Welcome brand={brand} result={result} />, result?.ok === false ? 400 : 200);
  if (!isEmail(brand.sender))
    return page({
      ok: false,
      message: "Enter the address emails should come from, like gallery@yourstudio.com.",
    });
  if (!isEmail(brand.email))
    return page({ ok: false, message: "Enter your own email address so the test has somewhere to go." });
  await saveConfig("brand", brand);
  try {
    if (!(env as Partial<Env>).EMAIL)
      throw Object.assign(new Error("This Worker has no send_email binding named EMAIL."), {
        code: "NO_BINDING",
      });
    await sendTest(brand, brand.email);
    return page({
      ok: true,
      message: `Test email sent to ${brand.email}. Check your inbox, and the spam folder just in case.`,
    });
  } catch (error) {
    console.error(error);
    const { code, message, fix } = emailError(error);
    return page({ ok: false, code, message, fix });
  }
});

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
    font: typeof form.font === "string" && Object.hasOwn(typefaces, form.font) ? form.font : old.font,
    cover:
      typeof form.cover === "string" && Object.hasOwn(coverHeights, form.cover)
        ? (form.cover as CoverHeight)
        : old.cover,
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
    return back(c, "/admin/settings", "Your current password is incorrect.", true, "password");
  if (password.length < 8) return back(c, "/admin/settings", "Use at least 8 characters.", true, "password");
  const auth = { hash: await hashPassword(password), secret: randomSecret() };
  await saveConfig("auth", auth);
  return signIn(c, auth.secret);
});

app.notFound(async (c) => c.html(<NotFound brand={(await loadConfig()).brand} />, 404));

export default app;
