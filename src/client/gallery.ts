/**
 * Gallery viewer. The URL hash is the single source of truth: "#<photo id>" opens that photo,
 * so links to individual photos work and the back button closes the viewer.
 */
import type { Exif } from "./exif.ts";

interface Photo {
  id: string;
  name: string;
  w: number;
  h: number;
  size: number;
  exif: Exif;
  t: string;
  d: string;
  hd?: string; // 3200 px, for photos larger than the 2048 px web size
}

const $ = (id: string) => document.getElementById(id)!;
const photos: Photo[] = JSON.parse($("photos").textContent!);
const viewer = $("viewer");
const img = $("photo") as HTMLImageElement;
const download = document.getElementById("download") as HTMLAnchorElement | null;
let index = -1;

const bytes = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.round(n / 1e3)} KB`);
/**
 * The rendition to show: the 3200 px one when the photo, fitted to the screen, needs more device
 * pixels than the 2048 px web size has (a large or high-DPI display), otherwise the web size.
 */
const best = (p: Photo) => {
  const fit = Math.min(innerWidth / p.w, innerHeight / p.h, 1);
  return p.hd && Math.max(p.w, p.h) * fit * devicePixelRatio > 2048 * 1.15 ? p.hd : p.d;
};

const taken = (iso?: string) =>
  iso && new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

function show() {
  const i = photos.findIndex((p) => p.id === location.hash.slice(1));
  if (i < 0 && index >= 0)
    document.querySelector(`[href="#${photos[index]!.id}"]`)?.scrollIntoView({ block: "center" });
  viewer.hidden = i < 0;
  document.body.classList.toggle("locked", i >= 0);
  index = i;
  const p = photos[i];
  if (!p) return;

  // The thumbnail is already cached, so show it instantly and swap in the full image when decoded.
  img.src = p.t;
  const src = best(p);
  const full = new Image();
  full.src = src;
  full.decode().then(
    () => index === i && (img.src = src),
    () => index === i && src !== p.d && (img.src = p.d),
  );
  for (const n of [photos[i + 1], photos[i - 1]]) if (n) new Image().src = best(n);

  $("counter").textContent = `${i + 1} / ${photos.length}`;
  download?.setAttribute("href", `${location.pathname}/p/${p.id}`);
  $("info-name").textContent = p.name;
  const e = p.exif;
  const rows = [
    ["Dimensions", `${p.w} × ${p.h} px · ${((p.w * p.h) / 1e6).toFixed(1)} MP`],
    ["File size", bytes(p.size)],
    ["Taken", taken(e.taken)],
    ["Camera", e.camera],
    ["Lens", e.lens],
    ["Exposure", [e.shutter, e.aperture, e.iso, e.focal].filter(Boolean).join("  ·  ")],
  ];
  $("info-list").replaceChildren(
    ...rows.flatMap(([label, value]) => {
      if (!value) return [];
      const [dt, dd] = [document.createElement("dt"), document.createElement("dd")];
      dt.textContent = label!;
      dd.textContent = value;
      return [dt, dd];
    }),
  );
}

const go = (step: number) =>
  index >= 0 && location.replace(`#${photos[(index + step + photos.length) % photos.length]!.id}`);
const close = () => {
  history.replaceState(null, "", location.pathname + location.search);
  show();
};
const toggleInfo = () => viewer.classList.toggle("show-info");

$("prev").onclick = () => go(-1);
$("next").onclick = () => go(1);
$("close").onclick = close;
$("info-toggle").onclick = toggleInfo;
addEventListener("hashchange", show);
addEventListener("keydown", (e) => {
  if (index < 0 || e.metaKey || e.ctrlKey) return;
  const actions: Record<string, () => unknown> = {
    ArrowLeft: () => go(-1),
    ArrowRight: () => go(1),
    Escape: close,
    i: toggleInfo,
  };
  actions[e.key]?.();
});

let touchX = 0;
const stage = $("stage");
stage.addEventListener("touchstart", (e) => (touchX = e.touches[0]!.clientX), { passive: true });
stage.addEventListener("touchend", (e) => {
  const dx = e.changedTouches[0]!.clientX - touchX;
  if (Math.abs(dx) > 50) go(dx < 0 ? 1 : -1);
});

// View-only galleries: no right-click "Save image as…" on photos.
if (document.body.classList.contains("protect"))
  addEventListener("contextmenu", (e) => (e.target as Element).tagName === "IMG" && e.preventDefault());

show();
