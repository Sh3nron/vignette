# Changelog

Every change people will notice, newest first. The Release workflow turns the **Unreleased** section into the next version's release notes, so write for the photographers who run Vignette: what changed for them, not how the code changed. See [RELEASING.md](RELEASING.md).

## Unreleased

## [1.1.0] - 2026-12-06

- The dashboard opens in dark mode, and a small switch in the top bar changes it to light or to match your device. It remembers your choice on that browser
- The dashboard's light theme now follows Lightroom: cool grey panels, white fields and Adobe blue for where you are and the main button on each page. Your accent colour now belongs to your galleries only
- A fresh look for the dashboard: calmer colours, clearer fields and buttons, tidier album cards and a sign-in page to match, in light and dark
- Settings are grouped into Brand, Gallery theme, Watermark and Email, and Save stays in reach at the bottom of the screen as you scroll
- Galleries are more refined: dates, counts and photo details are set in a clean sans-serif beside your typeface, the photo grid fits more photos per row on wide screens, and your message to the client is set off with a line in your accent colour
- The password page and client portals are more polished, with your accent colour on the lock and a card around the form

## [1.0.0] - 2026-11-10

The first stable release of Vignette.

### Galleries

- Password-protected albums with a full-bleed cover, a justified photo grid and a full-screen viewer with keyboard, swipe and links to each photo
- An info panel with dimensions, file size, capture time, camera, lens and exposure; a bottom sheet on phones
- Download one photo or the whole album as a ZIP, or make an album view only
- Client portals: one permanent link and password per client, listing every album made for them
- Motion throughout: photos fly between the grid and the viewer, album cards grow into their gallery, and the photo follows your finger on touch screens. All of it turns off with the system's reduce motion setting.

### Dashboard

- Set up on first visit; albums, clients, uploads, cover photos and passwords
- Album and client pages lead with their details; the link, copy buttons and email invitation open from a Share button
- Photos are resized, watermarked and read for EXIF in your browser, so the Worker only stores them
- Branding: logo, colours, contact details and 20 typefaces, with Google Fonts served from your own domain; choose a half (default), full or slim cover photo for your albums
- Branded client emails through Cloudflare Email Sending
- Settings → Diagnostics checks every Cloudflare service Vignette uses, sends a test email, and copies a report for a coding agent
- Settings → Diagnostics → Updates says when a new stable release is out and how to install it
- Database changes apply themselves after an update, and older photos rebuild in one click
