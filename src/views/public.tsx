import { coverHeights } from "../db.ts";
import type { Album, AlbumCard, Brand, Client, Photo } from "../db.ts";
import { hasHd } from "../renditions.ts";
import css from "../styles/gallery.css?inline";
import { Brandmark, Icon, imageUrl, Page, type Size } from "./layout.tsx";

const image = (p: Photo, size: Size) => imageUrl(p.album_id, p.id, size, p.rev);
/** Pairs an album's card on the portal with its gallery's cover, so one morphs into the other. */
const coverName = (album: string) => `cover-${album}`;
const longDate = (ms: number) => new Intl.DateTimeFormat("en", { dateStyle: "long" }).format(ms);

/** Website, email and phone links, shown wherever the brand appears. */
function Contact({ brand }: { brand: Brand }) {
  return (
    <nav class="contact">
      {brand.website && (
        <a href={brand.website} rel="noopener">
          <Icon name="link" />
          <span>{brand.website.replace(/^https?:\/\/(www\.)?|\/$/g, "")}</span>
        </a>
      )}
      {brand.email && (
        <a href={`mailto:${brand.email}`}>
          <Icon name="mail" />
          <span>{brand.email}</span>
        </a>
      )}
      {brand.phone && (
        <a href={`tel:${brand.phone.replace(/[^\d+]/g, "")}`}>
          <Icon name="phone" />
          <span>{brand.phone}</span>
        </a>
      )}
    </nav>
  );
}

const Masthead = ({ brand }: { brand: Brand }) =>
  brand.website ? (
    <a href={brand.website} class="home-link" aria-label="Back to website">
      <Brandmark brand={brand} />
    </a>
  ) : (
    <Brandmark brand={brand} />
  );

export function Home({ brand }: { brand: Brand }) {
  return (
    <Page title={brand.name || "Vignette"} brand={brand} css={css} bodyClass="center">
      <main class="card">
        <Masthead brand={brand} />
        <p class="muted">Client galleries are private. Use the link you were sent.</p>
        <Contact brand={brand} />
      </main>
    </Page>
  );
}

export function NotFound({ brand }: { brand: Brand }) {
  return (
    <Page title="Not found" brand={brand} css={css} bodyClass="center">
      <main class="card">
        <Masthead brand={brand} />
        <h1>Gallery not found</h1>
        <p class="muted">This link may have expired or the gallery was removed.</p>
        <Contact brand={brand} />
      </main>
    </Page>
  );
}

export function Gate({ title, brand, error }: { title: string; brand: Brand; error?: string }) {
  return (
    <Page title={title} brand={brand} css={css} bodyClass="center">
      <main class="card">
        <Masthead brand={brand} />
        <span class="lock">
          <Icon name="lock" />
        </span>
        <h1>{title}</h1>
        <p class="muted">This page is private. Enter the password you received to continue.</p>
        <form method="post" class="unlock">
          <input
            type="password"
            name="password"
            placeholder="Password"
            aria-label="Password"
            autocomplete="current-password"
            autofocus
            required
          />
          <button class="btn accent">Continue</button>
        </form>
        {error && <p class="error">{error}</p>}
      </main>
    </Page>
  );
}

export function Gallery(props: {
  album: Album;
  client?: Client;
  photos: Photo[];
  brand: Brand;
  origin: string;
}) {
  const { album, client, photos, brand } = props;
  const cover = photos.find((p) => p.id === album.cover) ?? photos[0];
  const data = photos.map((p) => ({
    id: p.id,
    name: p.name,
    w: p.width,
    h: p.height,
    size: p.size,
    exif: JSON.parse(p.exif),
    t: image(p, "t"),
    d: image(p, "d"),
    hd: hasHd(p) ? image(p, "h") : undefined,
  }));
  const head = (
    <>
      <meta property="og:title" content={album.title} />
      {cover && !album.password && !client?.password && (
        <meta property="og:image" content={props.origin + image(cover, "d")} />
      )}
    </>
  );
  return (
    <Page
      title={album.title}
      brand={brand}
      css={css}
      head={head}
      script="gallery"
      bodyClass={album.downloads ? "" : "protect"}
    >
      <header
        class={`hero hero-${Object.hasOwn(coverHeights, brand.cover) ? brand.cover : "half"}`}
        style={`--c:${cover?.color ?? "#222"}`}
      >
        <div
          class="hero-media"
          style={`view-transition-name:${coverName(album.id)}${cover ? `;background-image:url(${image(cover, "t")})` : ""}`}
        >
          {cover && <img src={image(cover, "d")} alt="" fetchpriority="high" />}
        </div>
        <div class="bar">
          <Masthead brand={brand} />
          {album.downloads > 0 && photos.length > 0 && (
            <a class="btn glass" href={`/a/${album.id}/download`}>
              <Icon name="download" />
              <span>Download all</span>
            </a>
          )}
        </div>
        <div class="title">
          {client && (
            <a class="crumb" href={`/c/${client.id}`}>
              <Icon name="back" /> All galleries
            </a>
          )}
          <p class="eyebrow">
            {longDate(album.created_at)} · {photos.length} {photos.length === 1 ? "photo" : "photos"}
          </p>
          <h1>{album.title}</h1>
        </div>
      </header>

      {album.description && <p class="intro">{album.description}</p>}

      <main class="grid">
        {photos.map((p, i) => (
          <a
            class="tile"
            href={`#${p.id}`}
            style={`--r:${(p.width / p.height).toFixed(4)};background:${p.color}`}
          >
            <img
              src={image(p, "t")}
              alt={p.name}
              width={p.width}
              height={p.height}
              loading={i < 12 ? "eager" : "lazy"}
              decoding="async"
            />
          </a>
        ))}
        {photos.length === 0 && <p class="muted empty">Photos are on their way. Check back soon.</p>}
      </main>

      <footer class="footer">
        <Brandmark brand={brand} />
        <Contact brand={brand} />
      </footer>

      <Viewer album={album} brand={brand} />
      <script
        type="application/json"
        id="photos"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replaceAll("<", "\\u003c") }}
      />
    </Page>
  );
}

/** A client's portal: every album made for them, newest first. */
export function Portal({ client, albums, brand }: { client: Client; albums: AlbumCard[]; brand: Brand }) {
  return (
    <Page title={client.name} brand={brand} css={css}>
      <header class="portal-head">
        <Masthead brand={brand} />
        <p class="eyebrow">Private galleries</p>
        <h1>{client.name}</h1>
      </header>
      <main class="albums">
        {albums.map((a) => (
          <a class="album" href={`/a/${a.id}`}>
            <div
              class="album-cover"
              style={`background:${a.color ?? "var(--soft)"};view-transition-name:${coverName(a.id)}`}
            >
              {a.cover && <img src={imageUrl(a.id, a.cover, "t", a.cover_rev)} alt="" loading="lazy" />}
            </div>
            <h2>{a.title}</h2>
            <p class="muted">
              {longDate(a.created_at)} · {a.count} {a.count === 1 ? "photo" : "photos"}
            </p>
          </a>
        ))}
        {albums.length === 0 && <p class="muted empty">Your first gallery is on its way.</p>}
      </main>
      <footer class="footer">
        <Brandmark brand={brand} />
        <Contact brand={brand} />
      </footer>
    </Page>
  );
}

/** Full-screen photo viewer with a Lightroom-style sliding info panel. Driven by gallery.ts. */
function Viewer({ album, brand }: { album: Album; brand: Brand }) {
  return (
    <div class="viewer" id="viewer" hidden>
      <div class="viewer-bar">
        <span id="counter" class="muted" />
        <div class="actions">
          <button class="icon-btn" id="info-toggle" aria-label="Photo info" title="Info (i)">
            <Icon name="info" />
          </button>
          {album.downloads > 0 && (
            <a class="icon-btn" id="download" aria-label="Download photo" title="Download">
              <Icon name="download" />
            </a>
          )}
          <button class="icon-btn" id="close" aria-label="Close" title="Close (Esc)">
            <Icon name="close" />
          </button>
        </div>
      </div>
      <div class="stage" id="stage">
        <button class="nav prev" id="prev" aria-label="Previous photo">
          <Icon name="prev" />
        </button>
        <figure class="frame">
          <img id="photo" alt="" />
          {album.watermark === 1 && <Watermark brand={brand} />}
        </figure>
        <button class="nav next" id="next" aria-label="Next photo">
          <Icon name="next" />
        </button>
      </div>
      <aside class="info" aria-label="Photo details">
        <div>
          <h2 id="info-name" />
          <dl id="info-list" />
        </div>
      </aside>
    </div>
  );
}

/** Overlay watermark: visible on screen only, never written into the image files. */
function Watermark({ brand }: { brand: Brand }) {
  const label = brand.name || "Vignette";
  return (
    <div
      class={`watermark ${brand.wmPosition}`}
      style={`width:${brand.wmSize}%;opacity:${brand.wmOpacity}`}
      aria-hidden="true"
    >
      {brand.logo ? (
        <img src={`/logo?v=${brand.logo}`} alt="" />
      ) : (
        <svg viewBox={`0 0 ${label.length * 12} 22`}>
          <text x="0" y="17" textLength={label.length * 12} lengthAdjust="spacing">
            {label}
          </text>
        </svg>
      )}
    </div>
  );
}
