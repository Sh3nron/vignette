import type { Child } from "hono/jsx";
import { coverHeights } from "../db.ts";
import type { Album, AlbumCard, Brand, Client, Photo } from "../db.ts";
import type { Check } from "../diagnostics.ts";
import type { RebuildPlan } from "../rebuild.ts";
import { docs } from "../email.tsx";
import css from "../styles/admin.css?inline";
import {
  agentPrompt,
  channel,
  commit,
  updateCommands,
  upstream,
  version,
  type Release,
  type UpdateCheck,
} from "../version.ts";
import {
  brightness,
  fontCss,
  Icon,
  imageUrl,
  logoUrl,
  Page,
  typefaces,
  uiStack,
  watermarkFor,
} from "./layout.tsx";

/** A one-line message after a redirect: "Changes saved." or what went wrong. */
type Flash = { text: string; error: boolean };

/**
 * The dashboard's own look, whatever the photographer's brand: Lightroom's neutral greys, with
 * Adobe blue marking where you are, what has focus and the one main action. The brand's accent
 * colour belongs to their galleries, so it isn't used here.
 */
const vars =
  // Dark unless the switch in the top bar says otherwise ("light", or "system" to follow the device).
  ':root{color-scheme:dark}:root[data-theme="light"]{color-scheme:light}:root[data-theme="system"]{color-scheme:light dark}' +
  ":root{--bg:light-dark(#e6e6e6,#0e0e10);--fg:light-dark(#2c2c2c,#ededed);" +
  "--card:light-dark(#f5f5f5,#17171a);--accent:light-dark(#2680eb,#3b8df0);--on-accent:#fff;" +
  '--font:ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}';

const bytes = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toFixed(1)} GB` : `${Math.max(0, n / 1e6).toFixed(1)} MB`;
const shortDate = (ms: number) => new Intl.DateTimeFormat("en", { dateStyle: "medium" }).format(ms);
const downloadLabels = ["View only", "Web-size downloads", "Full-res downloads"];

type Section = "albums" | "clients" | "settings";

function Shell(props: { brand: Brand; title: string; section: Section; flash?: Flash; children: Child }) {
  const link = (href: string, section: Section, label: string) => (
    <a href={href} aria-current={props.section === section ? "page" : undefined}>
      {label}
    </a>
  );
  return (
    <Page title={`${props.title} · Vignette`} brand={props.brand} css={css} vars={vars} script="admin" themed>
      <header class="topbar">
        <a href="/admin" class="logo">
          <img src="/icon.png" alt="" width="26" height="26" />
          <span>Vignette</span>
        </a>
        <nav>
          {link("/admin", "albums", "Albums")}
          {link("/admin/clients", "clients", "Clients")}
          {link("/admin/settings", "settings", "Settings")}
          <ThemeSwitch />
          <form method="post" action="/admin/logout">
            <button class="link">Log out</button>
          </form>
        </nav>
      </header>
      <main class="wrap">
        {props.flash && (
          <p
            class={props.flash.error ? "flash error" : "flash"}
            role={props.flash.error ? "alert" : "status"}
          >
            <Icon name={props.flash.error ? "alert" : "check"} />
            <span>{props.flash.text}</span>
          </p>
        )}
        {props.children}
      </main>
      <footer class="foot">
        <span>
          Vignette {version}
          {commit && <span class="commit"> · {commit}</span>}
        </span>
        <a href="/admin/settings/diagnostics#updates">Check for updates</a>
      </footer>
    </Page>
  );
}

/** Light, dark or follow the device: three icons in the top bar, the current one lit. */
function ThemeSwitch() {
  const mode = (name: "light" | "dark" | "system", icon: "sun" | "moon" | "monitor", label: string) => (
    <button type="button" data-theme-set={name} title={label} aria-label={label} aria-pressed="false">
      <Icon name={icon} />
    </button>
  );
  return (
    <div class="theme" role="group" aria-label="Colour theme">
      {mode("light", "sun", "Light")}
      {mode("system", "monitor", "Match system")}
      {mode("dark", "moon", "Dark")}
    </div>
  );
}

export function AuthPage({ brand, setup, error }: { brand: Brand; setup: boolean; error?: string }) {
  return (
    <Page title="Vignette" brand={brand} css={css} vars={vars} themed>
      <main class="auth">
        <img src="/icon.png" alt="" width="56" height="56" />
        {setup && <p class="step">Step 1 of 2</p>}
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

export function Albums(props: { brand: Brand; albums: AlbumCard[]; outdated: number; flash?: Flash }) {
  const { brand, albums, flash, outdated } = props;
  return (
    <Shell brand={brand} title="Albums" section="albums" flash={flash}>
      {outdated > 0 && (
        <p class="notice">
          <Icon name="refresh" />
          <span>
            {outdated} {outdated === 1 ? "photo was" : "photos were"} made by an older version of Vignette.{" "}
            <a href="/admin/settings#photos">Rebuild {outdated === 1 ? "it" : "them"}</a> to add sharper
            copies for large screens.
          </span>
        </p>
      )}
      <div class="head">
        <div>
          <h1>Albums</h1>
          {albums.length > 0 && (
            <p class="sub">
              {albums.length} {albums.length === 1 ? "album" : "albums"} ·{" "}
              {photoCount(albums.reduce((n, a) => n + a.count, 0))}
            </p>
          )}
        </div>
        <form method="post" action="/admin/albums" class="create">
          <input name="title" placeholder="New album title" aria-label="New album title" required />
          <button class="btn accent">
            <Icon name="plus" /> Create
          </button>
        </form>
      </div>
      {albums.length === 0 && (
        <p class="empty muted">
          <Icon name="image" />
          <strong>No albums yet</strong>
          <span>Create one above, then drop in your photos.</span>
        </p>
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
          <div class="cover">
            {a.cover && <img src={imageUrl(a.id, a.cover, "t", a.cover_rev)} alt="" loading="lazy" />}
          </div>
          <div class="meta">
            <h2>{a.title}</h2>
            <p class="muted">
              {photoCount(a.count)} · {bytes(a.bytes)} · {shortDate(a.updated_at)}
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

/** Opens the Share dialog. `command` is native; admin.ts stands in where it isn't supported yet. */
const ShareButton = () => (
  <button type="button" class="btn accent" commandfor="share" command="show-modal">
    <Icon name="share" /> Share
  </button>
);

/**
 * The Share dialog: the link, copy buttons and the email form, for an album or a client portal.
 * It opens from the Share button in the page's header. Who to email is
 * picked right here: for an album, any client or a brand-new one; a missing email address can be
 * typed in and is saved to the client. Fields for the other choices stay disabled until chosen.
 */
function Share(props: {
  link: string;
  title: string;
  password: string | null;
  action: string;
  sender: string;
  button: string;
  sent?: number | null;
  /** The client this is shared with now: the album's client, or the portal's owner. */
  client?: Client;
  /** Albums only: every client, to pick another or add one. */
  clients?: Client[];
  /** Albums only: the album has its own password, whichever client it goes to. */
  albumLocked?: boolean;
}) {
  const { client, clients, password } = props;
  const picking = clients !== undefined;
  const mode = !client ? "new" : client.email ? "ok" : "noemail";
  const show = (when: string) => ({ hidden: mode !== when, disabled: mode !== when });
  return (
    <dialog id="share" class="dialog" closedby="any" aria-labelledby="share-title">
      <div class="dialog-head">
        <h2 id="share-title">Share “{props.title}”</h2>
        <button type="button" class="icon-btn" commandfor="share" command="close" aria-label="Close">
          <Icon name="close" />
        </button>
      </div>
      <div class="stack">
        <h3 class="first">Link</h3>
        <div class="row">
          <input readonly value={props.link} aria-label="Link" class="link-field" />
          <button type="button" class="btn" data-copy={props.link}>
            <Icon name="copy" /> Copy
          </button>
        </div>
        {password && (
          <div class="row buttons">
            <button
              type="button"
              class="btn"
              data-copy={`${props.title}\n${props.link}\nPassword: ${password}`}
            >
              <Icon name="copy" /> Copy link with password
            </button>
          </div>
        )}

        <h3>Email</h3>
        {!props.sender ? (
          <div class="callout">
            <p>
              <strong>Email isn't set up yet.</strong> Add the address client emails come from, then send a
              branded invitation from here.
            </p>
            <a class="btn" href="/admin/settings#email">
              Set up email
            </a>
          </div>
        ) : (
          <form method="post" action={props.action} class="stack" data-locked={props.albumLocked ? "1" : ""}>
            {picking && clients.length > 0 && (
              <Field label="Send to">
                <select name="client" data-recipient>
                  {clients.map((c) => (
                    <option
                      value={c.id}
                      selected={c.id === client?.id}
                      data-email={c.email}
                      data-locked={c.password ? "1" : ""}
                    >
                      {c.name}
                      {c.email ? ` · ${c.email}` : " · no email yet"}
                    </option>
                  ))}
                  <option value="new" selected={!client}>
                    + New client…
                  </option>
                </select>
              </Field>
            )}
            {picking && clients.length === 0 && <input type="hidden" name="client" value="new" />}
            {picking && (
              <fieldset class="stack" data-when="new" {...show("new")}>
                <Field label="Client name">
                  <input name="name" placeholder="Mara Ellis" autocomplete="off" required />
                </Field>
                <Field label="Their email">
                  <input
                    type="email"
                    name="email"
                    placeholder="mara@example.com"
                    autocomplete="off"
                    required
                  />
                </Field>
              </fieldset>
            )}
            <fieldset class="stack" data-when="noemail" {...show("noemail")}>
              <Field label="Their email" hint="Saved to the client, so you only type it once.">
                <input type="email" name="email" placeholder="name@example.com" autocomplete="off" required />
              </Field>
            </fieldset>
            <label class="check" data-when-locked hidden={!password}>
              <input type="checkbox" name="include_password" checked /> Include the password
            </label>
            <button class="btn accent">
              <Icon name="send" /> {props.button}
            </button>
            <p class="hint">
              {props.sent && client?.email
                ? `Last emailed ${shortDate(props.sent)} to ${client.email}.`
                : picking
                  ? "Sends a branded invitation, and adds this album to the client's portal."
                  : "Sends a branded invitation with the portal link."}
            </p>
          </form>
        )}
      </div>
    </dialog>
  );
}

export function Editor(props: {
  album: Album;
  client?: Client;
  clients: Client[];
  photos: Photo[];
  brand: Brand;
  origin: string;
  flash?: Flash;
}) {
  const { album, client, photos, brand } = props;
  const link = `${props.origin}/a/${album.id}`;
  const base = `/admin/albums/${album.id}`;
  const watermark = album.watermark === 2 ? JSON.stringify(watermarkFor(brand)) : undefined;
  return (
    <Shell brand={brand} title={album.title} section="albums" flash={props.flash}>
      <a href="/admin" class="back">
        <Icon name="back" /> Albums
      </a>
      <div class="head">
        <div>
          <h1>{album.title}</h1>
          <p class="badges">
            <span class="badge">{photoCount(photos.length)}</span>
            {(album.password || client?.password) && (
              <span class="badge">
                <Icon name="lock" /> Password
              </span>
            )}
            <span class="badge">{downloadLabels[album.downloads]}</span>
            {client && <span class="badge">{client.name}</span>}
          </p>
        </div>
        <div class="row buttons">
          <a class="btn" href={link} target="_blank">
            <Icon name="eye" /> View gallery
          </a>
          <ShareButton />
        </div>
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
                <img src={imageUrl(album.id, p.id, "t", p.rev)} alt={p.name} title={p.name} loading="lazy" />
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
            <h3>Access</h3>
            <Field
              label="Client"
              hint={
                <>
                  Shows this album in the client's portal. Add a new client from Share, or on the{" "}
                  <a href="/admin/clients">Clients page</a>.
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
            <h3>Photos</h3>
            <Field
              label="Watermark"
              hint="A burned-in watermark is drawn into photos as they upload. After changing it, save, then rebuild to update the photos already here."
            >
              <select name="watermark">
                {["None", "Overlay in gallery", "Burn into images"].map((label, i) => (
                  <option value={i} selected={album.watermark === i}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
            {photos.length > 0 && (
              <Rebuild
                url={`/admin/renditions?album=${album.id}`}
                label={`Rebuild ${photoCount(photos.length)}`}
              />
            )}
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
      <Share
        link={link}
        title={album.title}
        password={album.password ?? client?.password ?? null}
        action={`${base}/notify`}
        client={client}
        clients={props.clients}
        albumLocked={!!album.password}
        sender={brand.sender}
        button={album.notified_at ? "Email about new photos" : "Email client"}
        sent={album.notified_at}
      />
    </Shell>
  );
}

type ClientRow = Client & { count: number; cover: string | null };

export function Clients({ brand, clients, flash }: { brand: Brand; clients: ClientRow[]; flash?: Flash }) {
  return (
    <Shell brand={brand} title="Clients" section="clients" flash={flash}>
      <div class="head">
        <div>
          <h1>Clients</h1>
          {clients.length > 0 && (
            <p class="sub">One link and one password for everything you shoot for them.</p>
          )}
        </div>
        <form method="post" action="/admin/clients" class="create">
          <input name="name" placeholder="New client name" aria-label="New client name" required />
          <button class="btn accent">
            <Icon name="plus" /> Add
          </button>
        </form>
      </div>
      {clients.length === 0 && (
        <p class="empty muted">
          <Icon name="users" />
          <strong>No clients yet</strong>
          <span>Add a recurring client to give them one link for every shoot, now and in the future.</span>
        </p>
      )}
      <div class="cards">
        {clients.map((c) => (
          <a class="album" href={`/admin/clients/${c.id}`}>
            <div class="cover">{c.cover && <img src={coverOf(c.cover)} alt="" loading="lazy" />}</div>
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
  flash?: Flash;
}) {
  const { client, albums, brand } = props;
  const link = `${props.origin}/c/${client.id}`;
  const base = `/admin/clients/${client.id}`;
  return (
    <Shell brand={brand} title={client.name} section="clients" flash={props.flash}>
      <a href="/admin/clients" class="back">
        <Icon name="back" /> Clients
      </a>
      <div class="head">
        <div>
          <h1>{client.name}</h1>
          <p class="badges">
            <span class="badge">
              {albums.length} {albums.length === 1 ? "album" : "albums"}
            </span>
            {client.password && (
              <span class="badge">
                <Icon name="lock" /> Password
              </span>
            )}
            {client.email && <span class="badge">{client.email}</span>}
          </p>
        </div>
        <div class="row buttons">
          <a class="btn" href={link} target="_blank">
            <Icon name="eye" /> View portal
          </a>
          <ShareButton />
        </div>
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
            <p class="empty muted">
              <Icon name="image" />
              <strong>No albums yet</strong>
              <span>Albums you create here appear in the portal right away.</span>
            </p>
          )}
          <AlbumCards albums={albums} />
        </section>

        <aside class="side">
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
      <Share
        link={link}
        title={client.name}
        password={client.password}
        action={`${base}/notify`}
        client={client}
        sender={brand.sender}
        button="Email portal link"
      />
    </Shell>
  );
}

/** Settings' two pages: everything you set, and checking that it all works. */
function SettingsHead({ tab }: { tab: "general" | "diagnostics" }) {
  return (
    <div class="head tabbed">
      <h1>Settings</h1>
      <nav class="tabs" aria-label="Settings">
        <a href="/admin/settings" aria-current={tab === "general" ? "page" : undefined}>
          General
        </a>
        <a href="/admin/settings/diagnostics" aria-current={tab === "diagnostics" ? "page" : undefined}>
          Diagnostics
        </a>
      </nav>
    </div>
  );
}

export function Settings(props: { brand: Brand; plan: RebuildPlan; flash?: Flash }) {
  const { brand, flash } = props;
  const face = (Object.hasOwn(typefaces, brand.font) && typefaces[brand.font]) || typefaces.serif!;
  return (
    <Shell brand={brand} title="Settings" section="settings" flash={flash}>
      <SettingsHead tab="general" />
      <div class="settings">
        <form method="post" enctype="multipart/form-data" class="column">
          <section class="panel stack">
            <h2>Brand</h2>
            <p class="lede">Who the galleries are from, and how clients reach you.</p>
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
          </section>

          <section class="panel stack">
            <h2>Gallery theme</h2>
            <p class="lede">The colours and typeface your clients see.</p>
            <div class="pair">
              <Field label="Background">
                <input type="color" name="bg" value={brand.bg} />
              </Field>
              <Field label="Accent">
                <input type="color" name="accent" value={brand.accent} />
              </Field>
            </div>
            <Field
              label="Typeface"
              hint="Google Fonts are served from your own domain, so your clients' browsers never contact Google."
            >
              <select name="font" data-font-preview="font-preview">
                {(["Built in", "Google Fonts"] as const).map((group) => (
                  <optgroup label={group}>
                    {Object.entries(typefaces)
                      .filter(([, face]) => !!face.google === (group === "Google Fonts"))
                      .map(([key, face]) => (
                        <option
                          value={key}
                          selected={brand.font === key}
                          data-stack={face.stack}
                          data-ui={uiStack(face.stack)}
                          data-css={face.google ? fontCss(key) : ""}
                        >
                          {face.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </Field>
            <div
              class="font-preview"
              id="font-preview"
              aria-hidden="true"
              style={`background:${brand.bg};color:${brightness(brand.bg) > 0.6 ? "#161616" : "#f2efe9"};font-family:${face.stack};--ui:${uiStack(face.stack)}`}
            >
              {face.google && <link rel="stylesheet" href={fontCss(brand.font)} />}
              <small>June 14 · 48 photos</small>
              <strong>Summer in Lisbon</strong>
              <span>Thank you for a wonderful day. Your photos are ready.</span>
            </div>

            <Field label="Cover photo height" hint="How tall the photo at the top of each album is.">
              <select name="cover">
                {Object.entries(coverHeights).map(([key, label]) => (
                  <option value={key} selected={brand.cover === key}>
                    {label}
                  </option>
                ))}
              </select>
            </Field>
          </section>

          <section class="panel stack">
            <h2>Watermark</h2>
            <p class="lede">Your logo, or your name when there is no logo, over each photo.</p>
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
          </section>

          <section class="panel stack" id="email">
            <h2>Email</h2>
            <Field
              label="Sender address"
              hint={
                <>
                  Client emails come from this address, and replies go to your contact email. Its domain must
                  be onboarded to{" "}
                  <a href={docs.emailStart} target="_blank" rel="noopener">
                    Cloudflare Email Sending
                  </a>
                  . Save, then send a test from{" "}
                  <a href="/admin/settings/diagnostics#test-email">Diagnostics</a>.
                </>
              }
            >
              <input type="email" name="sender" value={brand.sender} placeholder="gallery@yourstudio.com" />
            </Field>
          </section>

          <div class="savebar">
            <span class="hint">Changes apply to every gallery as soon as you save.</span>
            <button class="btn accent">Save settings</button>
          </div>
        </form>

        <div class="column">
          <PhotosPanel plan={props.plan} />

          <details class="panel disclosure" id="password">
            <summary>
              <h2>Admin password</h2>
              <span class="btn">Change</span>
            </summary>
            <form method="post" action="/admin/password" class="stack">
              <Field label="Current password">
                <input type="password" name="current" autocomplete="current-password" required />
              </Field>
              <Field label="New password">
                <input type="password" name="password" minlength={8} autocomplete="new-password" required />
              </Field>
              <button class="btn accent">Change password</button>
              <p class="hint">Signs out every other device. Visitors re-enter album passwords.</p>
            </form>
          </details>
        </div>
      </div>
    </Shell>
  );
}

const statusIcon = { ok: "check", warn: "alert", fail: "alert", skip: "minus" } as const;
const statusLabel = { ok: "Working", warn: "Needs attention", fail: "Not working", skip: "Not checked" };

/**
 * Settings → Diagnostics: checks every Cloudflare binding Vignette depends on, with fixes and a
 * report for an agent; sends a test email; and says whether a newer Vignette is out.
 */
export function Diagnostics(props: {
  brand: Brand;
  checks: Check[];
  report: string;
  updates: UpdateCheck;
  testTo?: string;
  flash?: Flash;
}) {
  const { brand, checks } = props;
  const failing = checks.filter((c) => c.status === "fail" || c.status === "warn").length;
  return (
    <Shell brand={brand} title="Diagnostics" section="settings" flash={props.flash}>
      <SettingsHead tab="diagnostics" />
      <div class="settings">
        <section class="panel stack" id="checks">
          <div class="panel-head">
            <h2>Health checks</h2>
            <a class="btn" href="/admin/settings/diagnostics">
              <Icon name="refresh" /> Run again
            </a>
          </div>
          <p class={failing ? "summary bad" : "summary good"}>
            <Icon name={failing ? "alert" : "check"} />
            {failing ? `${failing} ${failing === 1 ? "problem" : "problems"} found` : "Everything is working"}
          </p>
          <ul class="checks">
            {checks.map((c, i) => (
              <li class={c.status} style={`--i:${i}`}>
                <span class="dot" title={statusLabel[c.status]}>
                  <Icon name={statusIcon[c.status]} />
                </span>
                <div>
                  <strong>{c.name}</strong>
                  <span class="sr">{statusLabel[c.status]}</span>
                  <p>{c.detail}</p>
                  {c.fix && <p class="fix">{c.fix}</p>}
                  {c.links && (
                    <p class="links">
                      {c.links.map((l) => (
                        <a href={l.url} target="_blank" rel="noopener">
                          {l.label} ↗
                        </a>
                      ))}
                    </p>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <div class="callout">
            <p>
              Stuck? Paste the report into Claude Code or another coding agent working in your Vignette
              repository. It explains the setup and every result.
            </p>
            <button type="button" class="btn" data-copy={props.report}>
              <Icon name="copy" /> Copy report for an AI agent
            </button>
          </div>
        </section>

        <div class="column">
          <Updates updates={props.updates} />

          <form method="post" action="/admin/settings/diagnostics" class="panel stack" id="test-email">
            <h2>Test email</h2>
            <Field label="Send a test to" hint="Proves that email reaches a real inbox.">
              <div class="row">
                <input
                  type="email"
                  name="to"
                  value={props.testTo ?? brand.email}
                  placeholder="you@example.com"
                  required
                />
                <button class="btn" disabled={!brand.sender}>
                  <Icon name="send" /> Send
                </button>
              </div>
            </Field>
            {!brand.sender && (
              <p class="hint">
                Save a sender address under <a href="/admin/settings#email">Settings → Email</a> first.
              </p>
            )}
          </form>
        </div>
      </div>
    </Shell>
  );
}

/** The running version against the newest stable release, and how to update. */
function Updates({ updates }: { updates: UpdateCheck }) {
  const latest = "error" in updates ? undefined : updates.latest;
  const available = "error" in updates ? false : updates.available;
  const badge = available ? (
    <span class="badge solid">{latest!.version} available</span>
  ) : channel === "development" ? (
    <span class="badge warn">Development build</span>
  ) : channel === "candidate" ? (
    <span class="badge warn">Release candidate</span>
  ) : "error" in updates ? (
    <span class="badge">Couldn't check</span>
  ) : (
    <span class="badge good">
      <Icon name="check" /> Up to date
    </span>
  );
  return (
    <section class="panel stack" id="updates">
      <h2>Updates</h2>
      <p class="version-line">
        <span>
          Running <strong>Vignette {version}</strong>
          {commit && <span class="muted"> · {commit}</span>}
        </span>
        {badge}
      </p>
      {channel !== "stable" && !available && (
        <p class="hint">
          {channel === "development"
            ? "This is unreleased code from the main branch. It hasn't been through release testing, and"
            : "This is a release candidate, published for testing before the stable release, and"}{" "}
          going back to an older release isn't supported once its database changes have run. Update to the
          next stable release when it's out.
        </p>
      )}
      {"error" in updates ? (
        <p class="hint">
          {updates.error} Releases are listed on{" "}
          <a href={`${upstream}/releases`} target="_blank" rel="noopener">
            GitHub
          </a>
          .
        </p>
      ) : available ? (
        <UpdateSteps release={updates.latest} />
      ) : (
        channel === "stable" && (
          <p class="hint">
            You have the newest stable release.{" "}
            <a href={updates.latest.url} target="_blank" rel="noopener">
              Release notes
            </a>
          </p>
        )
      )}
    </section>
  );
}

function UpdateSteps({ release }: { release: Release }) {
  const steps = updateCommands(release.version);
  return (
    <>
      <p class="hint">
        Vignette {release.version} is out
        {release.published && ` since ${shortDate(Date.parse(release.published))}`}. Updating keeps every
        album, photo and setting: database changes apply themselves on the first visit after the deploy.
      </p>
      {release.notes && (
        <details class="notes">
          <summary>What's new in {release.version}</summary>
          <Markdown text={release.notes} />
        </details>
      )}
      <p class="hint">
        <a href={release.url} target="_blank" rel="noopener">
          Full release notes on GitHub
        </a>
      </p>
      <h3>From your computer</h3>
      <p class="hint">In your copy of the repository:</p>
      <pre class="code">{steps}</pre>
      <div class="row buttons">
        <button type="button" class="btn" data-copy={steps}>
          <Icon name="copy" /> Copy commands
        </button>
      </div>
      <p class="hint">
        Deployed with the Deploy to Cloudflare button? It made a copy of Vignette in your GitHub account. Run
        the commands in that copy, then <code>git push</code>, and Cloudflare deploys it on its own.
      </p>
      <h3>With a coding agent</h3>
      <p class="hint">
        Paste this into Claude Code or another agent working in your repository. It updates to this release,
        checks and deploys.
      </p>
      <div class="row buttons">
        <button type="button" class="btn accent" data-copy={agentPrompt(release.version)}>
          <Icon name="copy" /> Copy instructions for an agent
        </button>
      </div>
    </>
  );
}

/** Release notes are Markdown; headings, bullets and paragraphs are all they use. */
function Markdown({ text }: { text: string }) {
  const plain = (line: string) => line.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_`]/g, "");
  const blocks: Child[] = [];
  let items: string[] = [];
  const flush = () => {
    if (items.length)
      blocks.push(
        <ul>
          {items.map((i) => (
            <li>{plain(i)}</li>
          ))}
        </ul>,
      );
    items = [];
  };
  for (const line of text.split(/\r?\n/)) {
    const bullet = /^\s*[-*]\s+(.*)/.exec(line);
    if (bullet) {
      items.push(bullet[1]!);
      continue;
    }
    flush();
    const heading = /^#+\s+(.*)/.exec(line);
    if (heading) blocks.push(<h4>{plain(heading[1]!)}</h4>);
    else if (line.trim()) blocks.push(<p>{plain(line)}</p>);
  }
  flush();
  return <div class="markdown">{blocks}</div>;
}

/** First-run step two: the business name and sender address, proven with a test email. */
export function Welcome(props: {
  brand: Brand;
  result?: { ok: boolean; message: string; code?: string; fix?: string };
}) {
  const { brand, result } = props;
  return (
    <Page title="Set up email · Vignette" brand={brand} css={css} vars={vars} script="admin" themed>
      <main class="auth wide">
        <img src="/icon.png" alt="" width="56" height="56" />
        <p class="step">Step 2 of 2</p>
        <h1>Set up client emails</h1>
        <p class="muted">
          Vignette emails your clients their gallery links through Cloudflare Email Sending. The sender
          address must be on a domain you've onboarded there.
        </p>
        {result?.ok ? (
          <div class="result good" role="status">
            <p>
              <Icon name="check" /> <strong>Email works.</strong> {result.message}
            </p>
            <a class="btn accent" href="/admin">
              Go to my albums
            </a>
          </div>
        ) : (
          <>
            {result && (
              <div class="result bad" role="alert">
                <p>
                  <Icon name="alert" />{" "}
                  <strong>{result.code ? "The test email wasn't sent." : result.message}</strong>
                </p>
                {result.code && (
                  <p class="muted">
                    {result.message} ({result.code})
                  </p>
                )}
                {result.fix && <p>{result.fix}</p>}
                {result.code && (
                  <p class="links">
                    <a href={docs.emailStart} target="_blank" rel="noopener">
                      Set up Email Sending ↗
                    </a>
                    <a href={docs.emailDomains} target="_blank" rel="noopener">
                      Onboard a domain ↗
                    </a>
                  </p>
                )}
              </div>
            )}
            <form method="post" class="stack">
              <Field label="Business name" hint="Shown as the sender's name and on your galleries.">
                <input name="name" value={brand.name} placeholder="Jane Doe Photography" />
              </Field>
              <Field label="Send client emails from" hint="Any address on your onboarded domain.">
                <input
                  type="email"
                  name="sender"
                  value={brand.sender}
                  placeholder="gallery@yourstudio.com"
                  required
                />
              </Field>
              <Field label="Your email" hint="Client replies go here, and so does the test email.">
                <input
                  type="email"
                  name="email"
                  value={brand.email}
                  placeholder="you@yourstudio.com"
                  required
                />
              </Field>
              <button class="btn accent">
                <Icon name="send" /> {result ? "Save and try again" : "Save and send a test"}
              </button>
            </form>
          </>
        )}
        {!result?.ok && (
          <a href="/admin" class="later">
            Skip for now. You can set this up later in Settings.
          </a>
        )}
      </main>
    </Page>
  );
}

const photoCount = (n: number) => `${n} ${n === 1 ? "photo" : "photos"}`;

const number = (n: number) => n.toLocaleString("en");

/** Settings → Photos: rebuilding photos made by an older version, and what it will take. */
function PhotosPanel({ plan }: { plan: RebuildPlan }) {
  const over = plan.used + plan.ops > plan.free;
  return (
    <section class="panel stack" id="photos">
      <h2>Photos</h2>
      {plan.total === 0 ? (
        <p class="hint">Every photo is up to date.</p>
      ) : (
        <>
          <p class="hint">
            <strong>
              {number(plan.total)} {plan.total === 1 ? "photo was" : "photos were"}
            </strong>{" "}
            made by an older version of Vignette. Rebuilding remakes their thumbnails and display copies from
            the originals: it adds sharper copies for large screens and applies each album's current
            watermark.
          </p>
          <ul class="plan">
            {plan.cloud > 0 && (
              <li>
                <strong>{photoCount(plan.cloud)} on Cloudflare</strong>, fast and with nothing to download:
                about {number(plan.ops)} image operations. Vignette has used {number(plan.used)} of the{" "}
                {number(plan.free)} free this month.
                {over &&
                  " That goes past the free allowance: paid plans are charged $0.50 per 1,000 beyond it, and on the Free plan Cloudflare stops at 5,000 and the rest are done in your browser."}
              </li>
            )}
            {plan.browser > 0 && (
              <li>
                <strong>{photoCount(plan.browser)} in your browser</strong>, downloading {bytes(plan.bytes)}{" "}
                of originals:{" "}
                {plan.binding
                  ? "they are over Cloudflare's 20 MB limit or in albums with a burned-in watermark, which only the browser draws."
                  : "Cloudflare image processing isn't set up (the IMAGES binding in wrangler.jsonc)."}
              </li>
            )}
          </ul>
          <Rebuild url="/admin/renditions" label={`Rebuild ${photoCount(plan.total)}`} accent />
          <p class="hint">
            Keep this tab open until it finishes. Stopping is safe: finished photos stay done.
          </p>
        </>
      )}
    </section>
  );
}

/** A client list cover: "album/photo/rev", as the clients query builds it. */
const coverOf = (cover: string) => {
  const [album, photo, rev] = cover.split("/");
  return imageUrl(album!, photo!, "t", Number(rev));
};

/** Rebuilds renditions in the browser, from the photos the given URL lists. Driven by admin.ts. */
function Rebuild(props: { url: string; label: string; accent?: boolean }) {
  return (
    <button type="button" class={props.accent ? "btn accent" : "btn"} data-rebuild={props.url}>
      <Icon name="refresh" /> <span>{props.label}</span>
    </button>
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
