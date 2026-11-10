<div align="center">

<img src="assets/icon.png" width="88" height="88" alt="">

# Vignette

**Private client galleries for photographers, on your own domain.**

Password-protected albums, client portals that grow with every shoot, your branding,<br>
a Lightroom-style viewer, one-click ZIP downloads and branded client emails.<br>
You deploy it once to your own Cloudflare account, and it's yours.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Sh3nron/vignette/tree/stable)

[![Latest release](https://img.shields.io/github/v/release/Sh3nron/vignette?label=stable&color=c9a26b)](https://github.com/Sh3nron/vignette/releases/latest)
[![CI](https://github.com/Sh3nron/vignette/actions/workflows/ci.yml/badge.svg)](https://github.com/Sh3nron/vignette/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-c9a26b.svg)](LICENSE)
![Runs on Cloudflare Workers](https://img.shields.io/badge/runs%20on-Cloudflare%20Workers-f38020.svg)

[Features](#features) · [Deploy](#deploy) · [Updating](#updating) · [How it works](#how-it-works) · [Security](#security) · [Develop](#develop)

<br>

<img src="assets/screenshots/gallery-hero.jpg" alt="A Vignette client gallery: full-bleed cover photo, album title and a Download all button" width="100%">

</div>

<br>

## Why Vignette

Delivering photos to clients shouldn't need a monthly subscription to someone else's platform. Vignette is a gallery server you own: a single Cloudflare Worker, under 5,000 lines of TypeScript, with one runtime dependency. Deploy it once, put it on your domain, and run everything from a web dashboard.

1. **Create an album** and drop in your photos. They are resized in your browser and stored in your own bucket.
2. **Set a password**, choose whether clients can download, and pick a cover.
3. **Share the link**, or send a branded invitation from the dashboard.

It is built to cost close to nothing to run:

- **Thumbnails appear instantly.** Each tile shows the photo's average colour, sized to its exact aspect ratio, until the thumbnail arrives. Thumbnails and web-size images are cached at the edge and in the browser for good.
- **No image-processing bill.** Resizing, watermarking, EXIF reading and checksums all happen in your browser when you upload. The Worker only streams bytes into R2. (Rebuilding older photos after an update can use Cloudflare Images instead, within its free monthly allowance.)
- **Album ZIPs cost almost no CPU.** Checksums are computed at upload, so `Download all` pipes R2 objects straight through a ZIP stream without the Worker reading a single pixel. Browsers show a real progress bar because the exact size is known before the first byte.
- **No framework runtime.** Pages are rendered on the server with Hono's JSX, and visitors get under 3 KB of gzipped JavaScript.

## Features

<table>
<tr>
<td width="50%" valign="top">

### For your clients

- A full-bleed cover with a justified photo grid, laid out in pure CSS
- A full-screen viewer with keyboard, swipe and deep links to each photo
- **One permanent link per client** that lists every shoot, now and in the future
- An **info panel** that slides out like Lightroom's: dimensions, megapixels, file size, capture time, camera, lens and exposure
- **Download one photo or the whole album** as a ZIP
- Works beautifully on phones (the info panel becomes a bottom sheet)
- Motion that feels considered: photos fly between the grid and the viewer, and all of it respects the system's reduce-motion setting

</td>
<td width="50%" valign="top">

### For you

- Your own password-protected dashboard, set up on first visit, in light or dark to match your system
- Albums with **optional passwords**: add, change or remove them at any time
- **Clients** for repeat customers: one portal link and one password for all of their albums
- **Download control** per album: view only, web-size or full resolution
- **Watermarks**: an on-screen overlay, or burned into the images at upload
- **Branding**: logo, colours, website link and contact details, and 20 typefaces (18 Google Fonts, served from your own domain so visitors never contact Google)
- **Client emails** when an album is created or updated, sent through Cloudflare Email Sending

</td>
</tr>
</table>

<img src="assets/screenshots/viewer-info.jpg" alt="The full-screen viewer with the info panel open, showing dimensions, file size, capture date, camera, lens and exposure" width="100%">

<table>
<tr>
<td width="62%"><img src="assets/screenshots/gallery-grid.jpg" alt="Justified photo grid"></td>
<td width="38%"><img src="assets/screenshots/mobile.jpg" alt="The gallery and info sheet on a phone"></td>
</tr>
</table>

### Client portals

Photograph the same people again and again? Add them once under **Clients**. They get one link, `/c/…`, and one password that opens every album you make for them. New shoots appear on that page as soon as you create them, so the link you sent last year still works and shows everything.

<img src="assets/screenshots/portal.jpg" alt="A client portal listing two private galleries for Mara and Theo Ellis" width="100%">

<img src="assets/screenshots/client.jpg" alt="The client page in the dashboard: albums, portal link, password and email button" width="100%">

### The dashboard

Drop photos onto an album and Vignette does the rest. **Share** has the link, the link with its password, and a branded invitation, each one click away.

<img src="assets/screenshots/editor.jpg" alt="Album editor with upload dropzone, photo grid and album settings" width="100%">

<img src="assets/screenshots/share.jpg" alt="The Share dialog: the album link, copy buttons and the email invitation" width="100%">

<table>
<tr>
<td width="50%"><img src="assets/screenshots/albums.jpg" alt="Album list"></td>
<td width="50%"><img src="assets/screenshots/settings.jpg" alt="Brand settings"></td>
</tr>
<tr>
<td width="50%"><img src="assets/screenshots/gate.jpg" alt="Password page for a private album"></td>
<td width="50%" align="center"><img src="assets/screenshots/email.jpg" alt="Branded email sent to the client" width="62%"></td>
</tr>
</table>

## Deploy

### One click

Press **Deploy to Cloudflare** above. Cloudflare copies the latest stable release into your GitHub account, creates the D1 database and R2 bucket, builds the project and deploys it. Then open `https://<your-worker>/admin` and **choose your admin password right away**: the first visitor to `/admin` claims the instance.

### From the command line

You need a Cloudflare account and [Vite+](https://viteplus.dev) (`curl -fsSL https://vite.plus | bash`).

```sh
git clone --branch stable https://github.com/Sh3nron/vignette && cd vignette
vp install
vp exec wrangler login
vp run deploy
```

Wrangler creates the database and bucket on the first deploy, and later deploys reuse whichever ones the Worker is already bound to, so `wrangler.jsonc` never needs your IDs. Vignette creates its own tables when you complete setup at `/admin`.

#### Your own settings

To pin your database and bucket, or to deploy to your own domain, put only those values in `wrangler.local.jsonc` next to `wrangler.jsonc`. Git ignores the file, so a public fork never carries your account's details. Vignette lays it over `wrangler.jsonc` when it builds, matching bindings by name, so everything else, including bindings added in later releases, still comes from the committed config:

```jsonc
{
  "d1_databases": [{ "binding": "DB", "database_id": "<your D1 database ID>" }],
  "r2_buckets": [{ "binding": "BUCKET", "bucket_name": "<your bucket>" }],
  "routes": [{ "pattern": "gallery.yourstudio.com", "custom_domain": true }],
}
```

`vp run deploy` picks it up automatically. Wrangler's D1 commands read `wrangler.jsonc` directly, so point them at the local file: `vp exec wrangler d1 execute DB --remote --config wrangler.local.jsonc --command "…"`.

### Updating

Vignette has [stable releases](https://github.com/Sh3nron/vignette/releases) with release notes, and every one is tested on a blank install and as an update from the release before it. The admin footer shows which version you're running, and **Settings → Diagnostics → Updates** tells you when a new stable release is out, with its notes, the commands to run and instructions you can paste into a coding agent.

To update, pull the release's tag into your copy and deploy (or `git push`, if Cloudflare builds your copy on push):

```sh
git pull https://github.com/Sh3nron/vignette v1.2.0
vp install
vp run deploy
```

Update to release tags or the `stable` branch, never to `main`: `main` is unreleased development code, and the admin labels it "Development build". Updates are automatic beyond that:

- **Database changes apply themselves.** Each install records which schema migrations it has run (`migrations` in `src/db.ts`), and the Worker applies any new ones on its first request after a deploy.
- **Photos catch up with one click.** When a release changes how photos are stored, such as the high-resolution copies added in this version, photos uploaded earlier are listed under **Settings → Photos** (and on the Albums page and in Diagnostics). **Rebuild** remakes them from the originals. Cloudflare does each photo it can through the [Images binding](https://developers.cloudflare.com/images/transform-images/bindings/), with nothing to download (5,000 free operations a month, about three per photo; Settings shows the estimate first). Your browser does the rest, the same way uploads are processed: originals over 20 MB, albums with a burned-in watermark, and everything if the binding is unavailable or the free allowance runs out on a Free plan. Image URLs carry a version, so visitors and the edge cache pick up the new files right away.

### Recommended: a custom domain

Add a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) such as `gallery.yourstudio.com`. Clients get a link on your brand, and the edge cache (the Cache API isn't available on `workers.dev`) serves thumbnails without touching R2.

### Client emails

Email notifications use [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/), which needs the Workers Paid plan and a domain on Cloudflare.

```sh
vp exec wrangler email sending enable yourstudio.com
```

First-run setup asks for the sender address (something like `gallery@yourstudio.com`) and sends you a test email; if it fails it tells you why and links to the Cloudflare docs. You can change it later under **Settings → Email**. Replies go to your contact email. In the album editor, **Share → Send to** picks an existing client or adds a new one with their email, then **Email client** sends the invitation and adds the album to that client's portal. The first email announces the gallery; later ones say it has been updated, and each includes a link to the client's portal. From a client's page, **Email portal link** sends the portal itself. Before you send, you can choose whether to include the password.

### Diagnostics

**Settings → Diagnostics** runs as you open it. It checks the D1 database, R2 storage (a write, read and delete), the newest photos' files, the edge cache, rate limiting and email setup, and can send a test email. Anything broken comes with a plain-language fix and links to the Cloudflare docs. **Copy report for an AI agent** copies the results as Markdown, with enough context for a coding agent working in your repository to fix them.

## How it works

```mermaid
flowchart LR
  subgraph Browser["Your browser (admin)"]
    U["Drop photos"] --> P["Resize · watermark · EXIF · CRC-32<br/>OffscreenCanvas"]
  end
  subgraph Edge["Cloudflare edge"]
    A["Static assets<br/>gallery.js · admin.js"]
    W["Worker<br/>Hono + JSX"]
    C[("Edge cache")]
  end
  D[("D1<br/>albums · photos · settings")]
  R[("R2<br/>originals · web · thumbs")]
  E["Email Sending"]

  P -- "stream original + renditions" --> W
  W --> R
  W --> D
  W --> E
  V["Client"] --> A
  V --> W
  W <--> C
```

| Request                     | What happens                                                                                                                                                                                     |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /a/:id`                | One D1 round trip loads the album, its photos and your brand. The page is rendered on the server, and a password page is shown if the album is locked.                                           |
| `GET /c/:id`                | A client's portal: the client and their album cards in one round trip. One password unlocks every album in it.                                                                                   |
| `GET /a/:id/i/:photo/t`     | A thumbnail or web image. The album's image pass is checked without touching D1 (or the full unlock check runs and renews the pass), then it comes from the edge cache with `immutable` headers. |
| `GET /a/:id/download`       | Checks the unlock cookie and download setting, then streams a Zip64-capable archive from R2 through a `FixedLengthStream`.                                                                       |
| `PUT /admin/…/photos/:id/o` | The original streams straight into R2 untouched. The `h` (3200 px), `d` (2048 px) and `t` (800 px) renditions come from your browser.                                                            |
| `/gallery.js`, `/admin.js`  | Static assets served before the Worker even starts.                                                                                                                                              |

Every photo is stored up to four ways: the untouched **original** (used for full-resolution downloads), a 2048 px **web** rendition (the viewer and web-size downloads), an 800 px **thumbnail** (the grid) and, for photos larger than 2048 px, a 3200 px **high-resolution** rendition. The viewer picks it only when the photo, fitted to the screen, needs more pixels than the web rendition has, as on Retina laptops and 4K/5K displays; phones and ordinary monitors never download it. When a watermark is burned in, it goes into every rendition except the original. Change an album's watermark later and **Rebuild** (under the watermark setting) applies it to the photos already there.

## Security

- **Admin password:** PBKDF2-SHA256 (100,000 iterations, the Workers maximum) with a random salt. Sessions are stateless HMAC-signed cookies (`HttpOnly`, `Secure`, `SameSite=Lax`). Changing your password rotates the signing key and signs out every other device.
- **Album and portal passwords** are access codes you share, so the admin can see them (to copy or email them again). An album opens with its own password or its client's portal password. An unlocked visitor's cookie signs the current password, so changing it revokes access immediately. Password checks use constant-time comparisons and are rate-limited per IP with the Workers Rate Limiting binding.
- **Originals and ZIPs** are only served after the album is unlocked and only if its download setting allows.
- **Images are locked with their album.** Every thumbnail and web image checks the same unlock cookie as the album page, so a copied image address opens nothing in another browser. Opening an album also sets a one-hour, HMAC-signed image pass, so a gallery's images are checked without a database read each; changing an album's password stops image access within the hour at the latest, and the page itself locks immediately. The edge cache sits behind that check, and private photos are marked `private` so only the visitor's own browser keeps them. Two narrow exceptions: the cover in a client email carries a signature for that one photo (email apps fetch images without cookies), and a password-free client portal shows each album's cover thumbnail. Like any web gallery, anyone who can see a photo can save what's on their screen. Use **View only** plus a **burned-in watermark** when that matters.
- **Location data stays private:** the EXIF reader never looks at GPS or serial numbers, so the info panel can't reveal them. Full-resolution downloads are your original files, untouched, so they keep whatever metadata you exported.
- A strict Content Security Policy, `frame-ancestors 'none'`, `noindex` on every page, and file-type checks on logo uploads.
- For extra protection, put `/admin/*` behind [Cloudflare Access](https://developers.cloudflare.com/cloudflare-one/applications/).

## Limits

|                |                                                                                                                                                      |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Upload formats | JPEG, PNG and WebP (anything your browser can decode)                                                                                                |
| Largest upload | 100 MB per file on Free and Pro zones, set by the [Workers request limit](https://developers.cloudflare.com/workers/platform/limits/#request-limits) |
| Album size     | No fixed limit; archives over 4 GB use Zip64 automatically                                                                                           |
| Emails         | Workers Paid plan, with 3,000 emails a month included                                                                                                |

## Develop

Vignette uses [Vite+](https://viteplus.dev) for everything. `vp dev` runs the real Workers runtime (workerd) through the Cloudflare Vite plugin, with local D1, R2, rate limiting and an email simulator that writes each message to disk.

```sh
vp install      # dependencies, plus Worker types from wrangler.jsonc
vp dev          # http://localhost:5173 (complete setup at /admin)
vp check        # format, lint and type check (Oxfmt, Oxlint, tsgo)
vp test         # Vitest: ZIP writer (checked with unzip), EXIF, auth, versions
vp run e2e      # Playwright: the production build, from setup to a client's download
vp build        # Worker + static assets in dist/
```

Work happens on `main` through pull requests; releases are cut from it by the Release workflow, after a release candidate. See [RELEASING.md](RELEASING.md), and [AGENTS.md](AGENTS.md) if a coding agent works on the code.

```
src/
├── worker.tsx        Routes: public galleries, downloads, images, admin
├── db.ts             D1 queries, settings and schema migrations
├── auth.ts           Password hashing, signed sessions and unlock tokens
├── zip.ts            Streaming stored-ZIP writer with Zip64
├── email.tsx         The client notification email
├── renditions.ts     Photo sizes, and the version older photos are rebuilt to
├── rebuild.ts        Rebuilding renditions through Cloudflare Images
├── diagnostics.ts    Settings → Diagnostics: a check for every binding
├── version.ts        The running version and the update check
├── views/            Server-rendered pages (Hono JSX)
├── client/
│   ├── gallery.ts    Viewer, info panel, keyboard and swipe
│   ├── admin.ts      Upload pipeline: resize, watermark, EXIF, CRC-32
│   └── exif.ts       A small EXIF reader (never reads GPS)
└── styles/           One stylesheet per surface, inlined into each page
site/                 The landing page: static files, deployed on their own
schema.sql            Applied automatically on first-run setup
```

### The landing page

`site/` is Vignette's public landing page: plain HTML and CSS with no build step, served by Cloudflare as static assets. It is separate from the gallery Worker, and you don't need it to run Vignette.

```sh
vp run site:dev       # preview at http://localhost:8788
vp run site:deploy    # deploy it to your Cloudflare account
```

## Credits

Built with [Hono](https://hono.dev), [Vite+](https://viteplus.dev) and the [Cloudflare Vite plugin](https://developers.cloudflare.com/workers/vite-plugin/). Made with [Claude Code](https://claude.com/claude-code) and Claude Opus. The sample photos in the screenshots come from [Unsplash](https://unsplash.com) via [Lorem Picsum](https://picsum.photos). The camera details shown are sample data.

## License

[MIT](LICENSE)
