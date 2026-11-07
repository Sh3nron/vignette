import type { Child } from "hono/jsx";
import type { Album, AlbumCard, Brand, Client, Photo } from "../db.ts";
import css from "../styles/admin.css?inline";
import { brightness, Icon, logoUrl, Page } from "./layout.tsx";

const vars = (b: Brand) =>
  ":root{color-scheme:light dark;--bg:light-dark(#f7f6f3,#0f0f10);--fg:light-dark(#18181b,#ececec);" +
  `--card:light-dark(#fff,#18181b);--accent:${b.accent};--on-accent:${brightness(b.accent) > 0.6 ? "#161616" : "#fff"};` +
  '--font:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}';

const bytes = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0, n / 1e6).toFixed(1)} MB`;
const shortDate = (ms: number) => new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(ms);
const downloadLabels = ["View only", "Web-size downloads", "Full-res downloads"];

function Shell(props: { brand: Brand; title: string; flash?: string; children: Child }) {
  return (
    <Page
      title={`${props.title} · Vignette`}
      brand={props.brand}
      css={css}
      vars={vars(props.brand)}
      script="admin"
    >
      <header class="topbar">
        <a href="/admin" class="logo">
          <img src="/icon.png" alt="" width="26" height="26" />
          <span>Vignette</span>
        </a>
        <nav>
          <a href="/admin">Albums</a>
          <a href="/admin/clients">Clients</a>
          <a href="/admin/settings">Settings</a>
          <form method="post" action="/admin/logout">
            <button class="link">Log out</button>
          </form>
        </nav>
      </header>
      <main class="wrap">
        {props.flash && (
          <p class="flash" role="status">
            {props.flash}
          </p>
        )}
        {props.children}
      </main>
    </Page>
  );
}

export function AuthPage({ brand, setup, error }: { brand: Brand; setup: boolean; error?: string }) {
  return (
    <Page title="Vignette" brand={brand} css={css} vars={vars(brand)}>
      <main class="auth">
        <img src="/icon.png" alt="" width="56" height="56" />
        <h1>{setup ? "Welcome to Vignette" : "Sign in"}</h1>
        <p class="muted">
          {setup
            ? "Choose the admin password for this gallery server. You'll use it to sign in from now on."
            : "Enter your admin password to manage your galleries."}
        </p>
        <form method="post" class="stack">
          <input
            type="password"
            name="password"
            placeholder="Password"
            aria-label="Password"
            minlength={setup ? 8 : undefined}
            autocomplete={setup ? "new-password" : "current-password"}
            autofocus
            required
          />
          {setup && (
            <input
              type="password"
              name="confirm"
              placeholder="Confirm password"
              aria-label="Confirm password"
              autocomplete="new-password"
              required
            />
          )}
          <button class="btn accent">{setup ? "Create admin account" : "Sign in"}</button>
        </form>
        {error && <p class="error">{error}</p>}
      </main>
    </Page>
  );
}

export function Albums({ brand, albums, flash }: { brand: Brand; albums: AlbumCard[]; flash?: string }) {
  return (
    <Shell brand={brand} title="Albums" flash={flash}>
      <div class="head">
        <h1>Albums</h1>
        <form method="post" action="/admin/albums" class="create">
          <input name="title" placeholder="New album title" aria-label="New album title" required />
          <button class="btn accent">
            <Icon name="plus" /> Create
          </button>
        </form>
      </div>
      {albums.length === 0 && (
        <p class="empty muted">No albums yet. Create one above, then drop in your photos.</p>
      )}
      <AlbumCards albums={albums} />
    </Shell>
  );
}

function AlbumCards({ albums }: { albums: AlbumCard[] }) {
  return (
    <div class="cards">
      {albums.map((a) => (
        <a class="album" href={`/admin/albums/${a.id}`}>
          <div class="cover">{a.cover && <img src={`/i/${a.id}/${a.cover}/t`} alt="" loading="lazy" />}</div>
          <div class="meta">
            <h2>{a.title}</h2>
            <p class="muted">
              {a.count} photos · {bytes(a.bytes)} · {shortDate(a.updated_at)}
            </p>
            <p class="badges">
              {a.locked > 0 && (
                <span class="badge">
                  <Icon name="lock" /> Password
                </span>
              )}
              <span class="badge">{downloadLabels[a.downloads]}</span>
              {a.client && <span class="badge">{a.client}</span>}
            </p>
          </div>
        </a>
      ))}
    </div>
  );
}

/** Link, copy buttons and the "email the client" form, for an album or a client portal. */
function Share(props: {
  link: string;
  title: string;
  password: string | null;
  action: string;
  to?: Client;
  sender: string;
  button: string;
  sent?: number | null;
}) {
  const { to, password } = props;
  return (
    <section class="panel">
      <h2>Share</h2>
      <div class="row">
        <input readonly value={props.link} aria-label="Link" />
        <button type="button" class="btn" data-copy={props.link}>
          <Icon name="copy" /> Copy
        </button>
      </div>
      {password && (
        <button type="button" class="btn" data-copy={`${props.title}\n${props.link}\nPassword: ${password}`}>
          <Icon name="copy" /> Copy link &amp; password
        </button>
      )}
      <form method="post" action={props.action} class="stack">
        {password && (
          <label class="check">
            <input type="checkbox" name="include_password" checked /> Include the password in the email
          </label>
        )}
        <button class="btn accent" disabled={!to?.email || !props.sender}>
          <Icon name="send" /> {props.button}
        </button>
        <p class="hint">
          {!props.sender
            ? "Add a sender address in Settings to email clients."
            : !to
              ? "Choose a client below to email them."
              : !to.email
                ? `Add an email address for ${to.name} to email them.`
                : props.sent
                  ? `Last emailed ${shortDate(props.sent)} to ${to.email}.`
                  : `Sends a branded invitation to ${to.email}.`}
        </p>
      </form>
    </section>
  );
}

export function Editor(props: {
  album: Album;
  client?: Client;
  clients: Client[];
  photos: Photo[];
  brand: Brand;
  origin: string;
  flash?: string;
}) {
  const { album, client, photos, brand } = props;
  const link = `${props.origin}/a/${album.id}`;
  const base = `/admin/albums/${album.id}`;
  const watermark =
    album.watermark === 2
      ? JSON.stringify({
          size: brand.wmSize,
          opacity: brand.wmOpacity,
          position: brand.wmPosition,
          logo: logoUrl(brand),
          text: brand.name || "Vignette",
        })
      : undefined;
  return (
    <Shell brand={brand} title={album.title} flash={props.flash}>
      <a href="/admin" class="back">
        <Icon name="back" /> Albums
      </a>
      <div class="head">
        <h1>{album.title}</h1>
        <a class="btn" href={link} target="_blank">
          <Icon name="eye" /> View gallery
        </a>
      </div>

      <div class="editor">
        <section>
          <label class="dropzone" data-album={album.id} data-watermark={watermark}>
            <input type="file" multiple accept="image/jpeg,image/png,image/webp" />
            <Icon name="upload" />
            <strong>Drop photos here or click to upload</strong>
            <span class="muted">JPEG, PNG or WebP. Originals are stored untouched.</span>
            <progress max="1" value="0" hidden />
            <span class="status" aria-live="polite" />
          </label>

          <form method="post" class="photos">
            {photos.map((p) => (
              <figure class="thumb" style={`background:${p.color}`}>
                <img src={`/i/${album.id}/${p.id}/t`} alt={p.name} title={p.name} loading="lazy" />
                {p.id === album.cover && <span class="badge solid">Cover</span>}
                <div class="tools">
                  <button
                    formaction={`${base}/cover`}
                    name="photo"
                    value={p.id}
                    title="Use as cover"
                    aria-label="Use as cover"
                  >
                    <Icon name="star" />
                  </button>
                  <button
                    formaction={`${base}/photos/delete`}
                    name="photo"
                    value={p.id}
                    title="Delete"
                    aria-label="Delete"
                    data-confirm={`Delete ${p.name}?`}
                  >
                    <Icon name="trash" />
                  </button>
                </div>
              </figure>
            ))}
          </form>
        </section>

        <aside class="side">
          <Share
            link={link}
            title={album.title}
            password={album.password ?? client?.password ?? null}
            action={`${base}/notify`}
            to={client}
            sender={brand.sender}
            button={album.notified_at ? "Email client about update" : "Email client"}
            sent={album.notified_at}
          />

          <form method="post" action={base} class="panel stack">
            <h2>Details</h2>
            <Field label="Title">
              <input name="title" value={album.title} required />
            </Field>
            <Field label="Message to client">
              <textarea name="description" rows={3}>
                {album.description}
              </textarea>
            </Field>
            <Field
              label="Client"
              hint={
                <>
                  Shows this album in the client's portal. <a href="/admin/clients">Manage clients</a>
                </>
              }
            >
              <select name="client_id">
                <option value="">No client</option>
                {props.clients.map((c) => (
                  <option value={c.id} selected={c.id === album.client_id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field
              label="Password"
              hint={
                client?.password
                  ? `Optional: ${client.name}'s portal password also opens this album.`
                  : "Leave empty for anyone with the link."
              }
            >
              <div class="row">
                <input name="password" id="album-password" value={album.password ?? ""} autocomplete="off" />
                <button type="button" class="btn" data-generate="album-password">
                  Generate
                </button>
              </div>
            </Field>
            <Field label="Downloads">
              <select name="downloads">
                {downloadLabels.map((label, i) => (
                  <option value={i} selected={album.downloads === i}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Watermark" hint="Burned-in watermarks apply to photos uploaded after the change.">
              <select name="watermark">
                {["None", "Overlay in gallery", "Burn into images"].map((label, i) => (
                  <option value={i} selected={album.watermark === i}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            <button class="btn accent">Save changes</button>
          </form>

          <form method="post" action={`${base}/delete`}>
            <button
              class="btn danger"
              data-confirm="Delete this album and all of its photos? This cannot be undone."
            >
              <Icon name="trash" /> Delete album
            </button>
          </form>
        </aside>
      </div>
    </Shell>
  );
}

type ClientRow = Client & { count: number; cover: string | null };

export function Clients({ brand, clients, flash }: { brand: Brand; clients: ClientRow[]; flash?: string }) {
  return (
    <Shell brand={brand} title="Clients" flash={flash}>
      <div class="head">
        <h1>Clients</h1>
        <form method="post" action="/admin/clients" class="create">
          <input name="name" placeholder="New client name" aria-label="New client name" required />
          <button class="btn accent">
            <Icon name="plus" /> Add
          </button>
        </form>
      </div>
      {clients.length === 0 && (
        <p class="empty muted">
          Add a recurring client to give them one link for every shoot, now and in the future.
        </p>
      )}
      <div class="cards">
        {clients.map((c) => (
          <a class="album" href={`/admin/clients/${c.id}`}>
            <div class="cover">{c.cover && <img src={`/i/${c.cover}/t`} alt="" loading="lazy" />}</div>
            <div class="meta">
              <h2>{c.name}</h2>
              <p class="muted">
                {c.count} {c.count === 1 ? "album" : "albums"}
                {c.email && ` · ${c.email}`}
              </p>
              {c.password && (
                <p class="badges">
                  <span class="badge">
                    <Icon name="lock" /> Password
                  </span>
                </p>
              )}
            </div>
          </a>
        ))}
      </div>
    </Shell>
  );
}

export function ClientEditor(props: {
  client: Client;
  albums: AlbumCard[];
  brand: Brand;
  origin: string;
  flash?: string;
}) {
  const { client, albums, brand } = props;
  const link = `${props.origin}/c/${client.id}`;
  const base = `/admin/clients/${client.id}`;
  return (
    <Shell brand={brand} title={client.name} flash={props.flash}>
      <a href="/admin/clients" class="back">
        <Icon name="back" /> Clients
      </a>
      <div class="head">
        <h1>{client.name}</h1>
        <a class="btn" href={link} target="_blank">
          <Icon name="eye" /> View portal
        </a>
      </div>

      <div class="editor">
        <section class="stack">
          <form method="post" action="/admin/albums" class="row">
            <input type="hidden" name="client_id" value={client.id} />
            <input
              name="title"
              placeholder={`New album for ${client.name}`}
              aria-label="New album title"
              required
            />
            <button class="btn accent">
              <Icon name="plus" /> Create
            </button>
          </form>
          {albums.length === 0 && (
            <p class="empty muted">No albums yet. Albums you create here appear in the portal right away.</p>
          )}
          <AlbumCards albums={albums} />
        </section>

        <aside class="side">
          <Share
            link={link}
            title={client.name}
            password={client.password}
            action={`${base}/notify`}
            to={client}
            sender={brand.sender}
            button="Email portal link"
          />

          <form method="post" action={base} class="panel stack">
            <h2>Details</h2>
            <Field label="Name">
              <input name="name" value={client.name} required />
            </Field>
            <Field label="Email">
              <input type="email" name="email" value={client.email} />
            </Field>
            <Field
              label="Portal password"
              hint="Opens the portal and every album in it. Leave empty for anyone with the link."
            >
              <div class="row">
                <input
                  name="password"
                  id="client-password"
                  value={client.password ?? ""}
                  autocomplete="off"
                />
                <button type="button" class="btn" data-generate="client-password">
                  Generate
                </button>
              </div>
            </Field>
            <button class="btn accent">Save changes</button>
          </form>

          <form method="post" action={`${base}/delete`}>
            <button
              class="btn danger"
              data-confirm="Remove this client? Their albums are kept, just no longer grouped."
            >
              <Icon name="trash" /> Remove client
            </button>
          </form>
        </aside>
      </div>
    </Shell>
  );
}

export function Settings({ brand, flash }: { brand: Brand; flash?: string }) {
  return (
    <Shell brand={brand} title="Settings" flash={flash}>
      <div class="head">
        <h1>Settings</h1>
      </div>
      <div class="settings">
        <form method="post" enctype="multipart/form-data" class="panel stack">
          <h2>Brand</h2>
          <Field label="Business name">
            <input name="name" value={brand.name} placeholder="Jane Doe Photography" />
          </Field>
          <Field
            label="Logo"
            hint="PNG or SVG with a transparent background works best. Also used for watermarks."
          >
            {brand.logo > 0 && (
              <img
                class="logo-preview"
                src={logoUrl(brand)}
                alt="Current logo"
                style={`background:${brand.bg}`}
              />
            )}
            <input type="file" name="logo" accept="image/png,image/jpeg,image/webp,image/svg+xml" />
          </Field>
          {brand.logo > 0 && (
            <label class="check">
              <input type="checkbox" name="remove_logo" /> Remove logo
            </label>
          )}
          <Field label="Website" hint="Your logo links back here from every gallery.">
            <input inputmode="url" name="website" value={brand.website} placeholder="https://example.com" />
          </Field>
          <div class="pair">
            <Field label="Contact email">
              <input type="email" name="email" value={brand.email} />
            </Field>
            <Field label="Phone">
              <input type="tel" name="phone" value={brand.phone} />
            </Field>
          </div>

          <h2>Gallery theme</h2>
          <div class="pair">
            <Field label="Background">
              <input type="color" name="bg" value={brand.bg} />
            </Field>
            <Field label="Accent">
              <input type="color" name="accent" value={brand.accent} />
            </Field>
          </div>
          <Field label="Typeface">
            <select name="font">
              <option value="serif" selected={brand.font === "serif"}>
                Editorial serif
              </option>
              <option value="sans" selected={brand.font === "sans"}>
                Modern sans
              </option>
            </select>
          </Field>

          <h2>Watermark</h2>
          <div class="pair">
            <Field label="Position">
              <select name="wmPosition">
                <option value="corner" selected={brand.wmPosition === "corner"}>
                  Bottom right
                </option>
                <option value="center" selected={brand.wmPosition === "center"}>
                  Center
                </option>
              </select>
            </Field>
            <Field label="Size (% of width)">
              <input type="number" name="wmSize" min="5" max="80" value={brand.wmSize} />
            </Field>
          </div>
          <Field label="Opacity">
            <input type="number" name="wmOpacity" min="0.1" max="1" step="0.05" value={brand.wmOpacity} />
          </Field>

          <h2>Email</h2>
          <Field
            label="Sender address"
            hint="Must be on a domain onboarded to Cloudflare Email Sending. Replies go to your contact email."
          >
            <input type="email" name="sender" value={brand.sender} placeholder="gallery@example.com" />
          </Field>
          <button class="btn accent">Save settings</button>
        </form>

        <form method="post" action="/admin/password" class="panel stack">
          <h2>Admin password</h2>
          <Field label="Current password">
            <input type="password" name="current" autocomplete="current-password" required />
          </Field>
          <Field label="New password">
            <input type="password" name="password" minlength={8} autocomplete="new-password" required />
          </Field>
          <button class="btn">Change password</button>
          <p class="hint">Signs out every other device. Visitors re-enter album passwords.</p>
        </form>
      </div>
    </Shell>
  );
}

function Field(props: { label: string; hint?: Child; children: Child }) {
  return (
    <label class="field">
      <span>{props.label}</span>
      {props.children}
      {props.hint && <small class="hint">{props.hint}</small>}
    </label>
  );
}
