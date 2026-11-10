/**
 * Gallery viewer. The URL hash is the single source of truth: "#<photo id>" opens that photo,
 * so links to individual photos work and the back button closes the viewer.
 *
 * Motion: opening a photo morphs it out of its tile (a view transition) and closing flies it
 * back; the next or previous photo slides in from the side it came from. On touch screens the
 * photo follows the finger: sideways to move through the album, down to put it away.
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
const stage = $("stage");
const img = $("photo") as HTMLImageElement;
const frame = img.parentElement!;
const download = document.getElementById("download") as HTMLAnchorElement | null;
const root = document.documentElement;
const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const ease = "cubic-bezier(0.2, 0.8, 0.2, 1)";
const easeIn = "cubic-bezier(0.4, 0, 1, 1)";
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

const target = () => photos.findIndex((p) => p.id === location.hash.slice(1));
const tile = (i: number) => document.querySelector<HTMLElement>(`.tile[href="#${photos[i]?.id}"]`);

/** Puts photo `i` in the viewer, or closes it when there is no such photo. */
function show(i: number) {
  viewer.hidden = i < 0;
  document.body.classList.toggle("locked", i >= 0);
  index = i;
  const p = photos[i];
  if (!p) return resetDrag();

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

/** Resolves once an image can be painted, or after a short wait so a slow one never stalls. */
const ready = (el: HTMLImageElement) =>
  Promise.race([el.decode().catch(() => {}), new Promise((r) => setTimeout(r, 250))]);

/**
 * Brings a tile into view, fully shown, with its photo painted. Keyboard focus that was in the
 * viewer comes back to this tile, the photo you were last looking at.
 */
function present(el: HTMLElement) {
  el.style.removeProperty("--delay");
  el.classList.remove("pending");
  el.querySelector("img")?.classList.remove("loading");
  el.scrollIntoView({ block: "center" });
  const focus = document.activeElement;
  if (focus === document.body || focus?.closest(".viewer, .tile")) el.focus({ preventScroll: true });
}

/**
 * Opens or closes the viewer with the photo flying between its tile and the stage. The cover
 * keeps its name for page-to-page morphs, so it steps out of this one.
 */
function morph(to: number) {
  const opening = to >= 0;
  const el = tile(opening ? to : index);
  const thumb = el?.querySelector("img");
  if (!el || !thumb || !document.startViewTransition || reduced.matches) {
    show(to);
    if (!opening && el) present(el);
    // No view transitions here: the viewer fades in instead. Never a CSS animation toggled by a
    // class: removing the class when a transition ends would replay it, flashing the gallery.
    if (opening && !reduced.matches)
      viewer.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, easing: ease });
    return;
  }
  const cover = document.querySelector<HTMLElement>(".hero-media");
  const coverName = cover?.style.viewTransitionName ?? "";
  cover?.style.setProperty("view-transition-name", "none");
  root.classList.toggle("closing", !opening);
  // While the photo is in the air, its tile is an empty slot, not a block of its colour.
  el.style.backgroundColor = "transparent";
  if (opening) thumb.style.viewTransitionName = "photo";

  const transition = document.startViewTransition(async () => {
    if (opening) {
      thumb.style.viewTransitionName = "";
      show(to);
      await ready(img);
    } else {
      show(to);
      present(el);
      thumb.style.viewTransitionName = "photo";
      await ready(thumb);
    }
  });
  void transition.finished.finally(() => {
    thumb.style.viewTransitionName = el.style.backgroundColor = "";
    cover?.style.setProperty("view-transition-name", coverName);
    root.classList.remove("closing");
  });
}

/** The next photo slides in from the side it lies on. */
function slide(direction: number) {
  if (!direction || reduced.matches) return;
  frame.animate(
    [
      { opacity: 0, translate: `${direction * 56}px 0` },
      { opacity: 1, translate: "0 0" },
    ],
    { duration: 420, easing: ease },
  );
}

/** Reacts to the hash: open, close, or step to another photo. */
function route() {
  const from = index;
  const to = target();
  if (from === to) return;
  if (from < 0 || to < 0) return morph(to);
  const n = photos.length;
  show(to);
  slide(to === (from + 1) % n ? 1 : to === (from - 1 + n) % n ? -1 : 0);
}

const go = (step: number) =>
  index >= 0 && location.replace(`#${photos[(index + step + photos.length) % photos.length]!.id}`);
const close = () => {
  history.replaceState(null, "", location.pathname + location.search);
  route();
};
const toggleInfo = () => viewer.classList.toggle("show-info");

$("prev").onclick = () => go(-1);
$("next").onclick = () => go(1);
$("close").onclick = close;
$("info-toggle").onclick = toggleInfo;
addEventListener("hashchange", route);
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

// ——— Touch: the photo follows the finger ———

let start: { x: number; y: number; t: number } | undefined;
let axis: "x" | "y" | undefined;
let dx = 0;
let dy = 0;

const zoomed = () => (visualViewport?.scale ?? 1) > 1.01;
visualViewport?.addEventListener("resize", () => viewer.classList.toggle("zoomed", zoomed()));

function resetDrag() {
  frame.style.translate = frame.style.scale = "";
  viewer.style.removeProperty("--pull");
  viewer.classList.remove("dragging");
}

stage.addEventListener(
  "touchstart",
  (e) => {
    if (e.touches.length > 1 || zoomed()) return (start = undefined);
    const t = e.touches[0]!;
    start = { x: t.clientX, y: t.clientY, t: e.timeStamp };
    axis = undefined;
    dx = dy = 0;
  },
  { passive: true },
);

stage.addEventListener(
  "touchmove",
  (e) => {
    if (!start || e.touches.length > 1) return;
    const t = e.touches[0]!;
    dx = t.clientX - start.x;
    dy = t.clientY - start.y;
    axis ??= Math.hypot(dx, dy) < 8 ? undefined : Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    if (!axis) return;
    viewer.classList.add("dragging");
    if (axis === "x") frame.style.translate = `${dx}px 0`;
    else {
      // Only downwards pulls it away; upwards resists.
      const pull = Math.max(0, dy);
      const lift = Math.min(0, dy) / 4;
      frame.style.translate = `${dx / 3}px ${pull + lift}px`;
      frame.style.scale = String(1 - Math.min(pull / 1600, 0.15));
      viewer.style.setProperty("--pull", String(Math.min(pull / 320, 1)));
    }
  },
  { passive: true },
);

stage.addEventListener("touchend", (e) => {
  if (!start || !axis) return (start = undefined);
  const speed = (axis === "x" ? Math.abs(dx) : dy) / Math.max(1, e.timeStamp - start.t);
  start = undefined;
  if (axis === "x" && (Math.abs(dx) > 70 || (Math.abs(dx) > 24 && speed > 0.45))) {
    // Throw the current photo the rest of the way, then the next one slides in behind it.
    const away = frame.animate([{ translate: `${Math.sign(dx) * innerWidth * 0.4}px 0`, opacity: 0 }], {
      duration: 140,
      easing: easeIn,
      fill: "forwards",
    });
    void away.finished.then(() => {
      resetDrag();
      go(dx < 0 ? 1 : -1);
      route();
      away.cancel();
    });
    return;
  }
  if (axis === "y" && (dy > 120 || (dy > 40 && speed > 0.5))) return close();
  // Not far enough: settle back.
  const from = { translate: frame.style.translate || "0 0", scale: frame.style.scale || "1" };
  resetDrag();
  if (!reduced.matches)
    frame.animate([from, { translate: "0 0", scale: "1" }], { duration: 300, easing: ease });
});

// On phones the info sheet slides back down when dragged down from its top.
const sheet = viewer.querySelector<HTMLElement>(".info")!;
let sheetY: number | undefined;
sheet.addEventListener(
  "touchstart",
  (e) => (sheetY = sheet.scrollTop <= 0 ? e.touches[0]!.clientY : undefined),
  {
    passive: true,
  },
);
sheet.addEventListener("touchend", (e) => {
  if (sheetY !== undefined && e.changedTouches[0]!.clientY - sheetY > 60) toggleInfo();
  sheetY = undefined;
});

// ——— Mouse: the controls step aside while you look ———

let idle: ReturnType<typeof setTimeout> | undefined;
const wake = () => {
  viewer.classList.remove("idle");
  clearTimeout(idle);
  idle = setTimeout(() => {
    const busy = viewer.matches(".show-info, :has(.viewer-bar:hover, .nav:hover, :focus-visible)");
    if (!viewer.hidden && !busy) viewer.classList.add("idle");
  }, 2600);
};
viewer.addEventListener("pointermove", (e) => e.pointerType === "mouse" && wake());
viewer.addEventListener("pointerdown", wake);
addEventListener("keydown", wake);

// ——— The grid: photos fade up out of their colour and rows rise in as they scroll into view ———

for (const el of document.querySelectorAll<HTMLImageElement>(".tile img")) {
  if (el.complete) continue;
  el.classList.add("loading");
  const done = () => el.classList.remove("loading");
  el.addEventListener("load", done, { once: true });
  el.addEventListener("error", done, { once: true });
}

if (!reduced.matches && "IntersectionObserver" in window) {
  const seen = new WeakSet<Element>();
  const observer = new IntersectionObserver(
    (entries) => {
      let order = 0;
      for (const entry of entries) {
        const el = entry.target as HTMLElement;
        const first = !seen.has(el);
        seen.add(el);
        // Tiles already on screen stay put; only those still below the fold wait to rise in.
        if (first && !entry.isIntersecting) {
          el.classList.add("pending");
          continue;
        }
        observer.unobserve(el);
        if (first) continue;
        // A row arrives as a quick cascade, capped so a big screenful never drags.
        el.style.setProperty("--delay", `${Math.min(order++, 6) * 50}ms`);
        el.classList.remove("pending");
        el.addEventListener("transitionend", () => el.style.removeProperty("--delay"), { once: true });
      }
    },
    { rootMargin: "0px 0px -6% 0px" },
  );
  for (const el of document.querySelectorAll(".tile")) observer.observe(el);
}

// View-only galleries: no right-click "Save image as…" on photos.
if (document.body.classList.contains("protect"))
  addEventListener("contextmenu", (e) => (e.target as Element).tagName === "IMG" && e.preventDefault());

// A shared link to one photo opens straight into it.
show(target());
