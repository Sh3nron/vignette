/**
 * Admin enhancements. Image processing happens here, in the photographer's browser: it makes
 * the thumbnail and web-size renditions, burns in watermarks, reads EXIF and computes CRCs.
 * That leaves the Worker nothing to do but stream bytes into R2.
 */
import { renditions } from "../renditions.ts";
import { crc32Blob } from "../crc32.ts";
import { readExif } from "./exif.ts";

interface Watermark {
  size: number;
  opacity: number;
  position: "center" | "corner";
  logo: string;
  text: string;
}

// Colour theme: dark unless chosen otherwise. /theme.js applies the saved choice before the page is
// drawn; this saves a new one, marks the current one, and crossfades between the two looks.
const themeButtons = document.querySelectorAll<HTMLElement>("[data-theme-set]");
const markTheme = () => {
  const current = document.documentElement.dataset.theme ?? "dark";
  for (const button of themeButtons)
    button.setAttribute("aria-pressed", String(button.dataset.themeSet === current));
};
markTheme();
for (const button of themeButtons) {
  button.addEventListener("click", () => {
    const apply = () => {
      document.documentElement.dataset.theme = button.dataset.themeSet;
      markTheme();
    };
    try {
      localStorage.setItem("vignette-theme", button.dataset.themeSet!);
    } catch {
      // Private windows can refuse storage: the choice then lasts until the page is closed.
    }
    if (document.startViewTransition && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
      document.startViewTransition(apply);
    } else apply();
  });
}

// Copy buttons, password generator and confirmation prompts.
addEventListener("click", (event) => {
  const el = (event.target as Element).closest<HTMLElement>("[data-copy],[data-generate],[data-confirm]");
  if (!el) return;
  const { copy, generate, confirm: question } = el.dataset;
  if (question && !confirm(question)) event.preventDefault();
  if (generate) {
    const alphabet = "23456789abcdefghjkmnpqrstuvwxyz";
    const password = crypto.getRandomValues(new Uint8Array(10)).reduce((s, n) => s + alphabet[n % 31], "");
    (document.getElementById(generate) as HTMLInputElement).value = password;
  }
  if (copy) {
    const label = el.lastChild!;
    const path = el.querySelector("path");
    const [text, icon] = [label.textContent, path?.getAttribute("d")];
    void navigator.clipboard.writeText(copy).then(() => {
      label.textContent = " Copied";
      path?.setAttribute("d", tick);
      el.classList.add("copied");
      setTimeout(() => {
        label.textContent = text;
        if (icon) path?.setAttribute("d", icon);
        el.classList.remove("copied");
      }, 1600);
    });
  }
});

const tick = "M5 12.5l4.5 4.5L19 7.5";

// A submitted form's button shows a spinner and can't be pressed twice while the server works.
addEventListener("submit", (event) => {
  const button = (event as SubmitEvent).submitter;
  if (!event.defaultPrevented && button?.classList.contains("btn")) button.classList.add("busy");
});
// Coming back with the back button restores the page as it was left, spinner and all.
addEventListener("pageshow", () => {
  for (const el of document.querySelectorAll(".busy")) el.classList.remove("busy");
});

// Dialogs open from buttons with `commandfor`, and close on Esc, the close button or a click
// outside. Browsers do all of that natively now; this covers the ones that don't yet.
if (!("command" in HTMLButtonElement.prototype))
  addEventListener("click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>("button[commandfor]");
    const dialog = button && document.getElementById(button.getAttribute("commandfor")!);
    if (!(dialog instanceof HTMLDialogElement)) return;
    if (button!.getAttribute("command") === "show-modal") dialog.showModal();
    else dialog.close();
  });
if (!("closedBy" in HTMLDialogElement.prototype))
  for (const dialog of document.querySelectorAll("dialog"))
    dialog.addEventListener("click", (e) => e.target === dialog && dialog.close());

// A link or redirect to a folded panel ("#password") or a dialog ("#share") opens it, and the
// message about it moves inside, where it's seen.
const opened = location.hash && document.getElementById(location.hash.slice(1));
const flash = document.querySelector(".flash");
if (opened instanceof HTMLDetailsElement) {
  opened.open = true;
  if (flash) opened.querySelector("form")?.prepend(flash);
}
if (opened instanceof HTMLDialogElement) {
  if (flash) opened.querySelector(".stack")?.prepend(flash);
  opened.showModal();
}

// Share panel: show the fields the chosen recipient needs (a new client's name and email, or an
// existing client's missing email) and the password checkbox when the album would be locked.
// Hidden fieldsets are disabled too, so the browser neither validates nor submits them.
for (const select of document.querySelectorAll<HTMLSelectElement>("select[data-recipient]")) {
  const form = select.form!;
  select.onchange = () => {
    const option = select.selectedOptions[0];
    const mode = select.value === "new" ? "new" : option?.dataset.email ? "ok" : "noemail";
    for (const set of form.querySelectorAll<HTMLFieldSetElement>("fieldset[data-when]"))
      set.hidden = set.disabled = set.dataset.when !== mode;
    const locked = !!form.dataset.locked || !!option?.dataset.locked;
    form.querySelector<HTMLElement>("[data-when-locked]")!.hidden = !locked;
  };
}

// Settings: preview the chosen typeface, loading a Google Font from this domain when needed.
const fontSelect = document.querySelector<HTMLSelectElement>("select[data-font-preview]");
if (fontSelect) {
  const preview = document.getElementById(fontSelect.dataset.fontPreview!)!;
  const show = () => {
    const { stack, css, ui } = fontSelect.selectedOptions[0]!.dataset;
    if (css && !document.querySelector(`link[href="${css}"]`))
      document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: css }));
    preview.style.fontFamily = stack!;
    preview.style.setProperty("--ui", ui!);
  };
  fontSelect.onchange = show;
  show();
}

const zone = document.querySelector<HTMLElement>("[data-album]");
if (zone) {
  const input = zone.querySelector("input")!;
  input.onchange = () => upload([...input.files!]);
  zone.ondragover = (e) => {
    e.preventDefault();
    zone.classList.add("over");
  };
  zone.ondragleave = () => zone.classList.remove("over");
  zone.ondrop = (e) => {
    e.preventDefault();
    zone.classList.remove("over");
    void upload([...e.dataTransfer!.files]);
  };
}

async function upload(selected: File[]) {
  const files = selected
    .filter((f) => /^image\/(jpeg|png|webp)$/.test(f.type))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  if (!files.length) return;
  const album = zone!.dataset.album!;
  const watermark: Watermark | undefined = zone!.dataset.watermark && JSON.parse(zone!.dataset.watermark);
  const logo = watermark?.logo ? await loadImage(watermark.logo) : undefined;
  const progress = zone!.querySelector("progress")!;
  const status = zone!.querySelector(".status")!;
  const failed: string[] = [];
  const start = Date.now(); // positions keep the sorted order across parallel uploads
  let done = 0;

  onbeforeunload = () => true;
  progress.hidden = false;
  zone!.classList.add("busy");
  const report = () => {
    progress.value = done / files.length;
    status.textContent = `Uploaded ${done} of ${files.length}`;
  };
  report();

  const queue = files.map((file, i) => ({ file, position: start + i }));
  const worker = async () => {
    for (let job; (job = queue.shift());) {
      try {
        await send(album, job.file, job.position, watermark && { ...watermark, image: logo });
      } catch (error) {
        console.error(job.file.name, error);
        failed.push(job.file.name);
      }
      done++;
      report();
    }
  };
  await Promise.all([worker(), worker()]);

  onbeforeunload = null;
  if (failed.length) alert(`These photos could not be uploaded:\n${failed.join("\n")}`);
  location.reload();
}

type Stamp = Watermark & { image?: HTMLImageElement };

/** Every rendition of a photo (see renditions.ts), each with the watermark burned in if given. */
async function renderAll(bitmap: ImageBitmap, watermark?: Stamp) {
  const display = await render(bitmap, renditions.web, watermark);
  return {
    display,
    files: {
      d: display,
      t: await render(bitmap, renditions.thumb, watermark),
      // Big high-DPI screens get a sharper rendition, when the photo has the pixels for it.
      ...(Math.max(bitmap.width, bitmap.height) > renditions.web && {
        h: await render(bitmap, renditions.hd, watermark),
      }),
    } as Record<string, Blob>,
  };
}

const put = (base: string, kind: string, body: Blob) =>
  fetch(`${base}/${kind}`, { method: "PUT", body, headers: { "content-type": body.type } }).then(ok);
const post = (url: string, body: object) =>
  fetch(url, {
    method: "POST",
    body: JSON.stringify(body),
    headers: { "content-type": "application/json" },
  }).then(ok);

async function send(album: string, file: File, position: number, watermark?: Stamp) {
  const id = crypto.randomUUID().replaceAll("-", "");
  const bitmap = await createImageBitmap(file);
  const { display, files } = await renderAll(bitmap, watermark);
  const meta = {
    position,
    name: file.name,
    width: bitmap.width,
    height: bitmap.height,
    size: file.size,
    crc: await crc32Blob(file),
    web_size: display.size,
    web_crc: await crc32Blob(display),
    web_type: display.type,
    color: average(bitmap),
    exif: file.type === "image/jpeg" ? readExif(await file.slice(0, 128 * 1024).arrayBuffer()) : {},
  };
  bitmap.close();

  const base = `/admin/albums/${album}/photos/${id}`;
  await Promise.all([
    put(base, "o", file),
    ...Object.entries(files).map(([kind, blob]) => put(base, kind, blob)),
  ]);
  await post(base, meta);
}

/**
 * Rebuild buttons: remake renditions from the originals, for photos made by an older version of
 * Vignette or after an album's watermark changed. Cloudflare does each photo it can (the Images
 * binding, nothing to download); the browser does the rest, exactly like an upload. Each photo
 * is finished (files stored, then recorded) before it counts, so stopping halfway breaks nothing.
 */
for (const button of document.querySelectorAll<HTMLButtonElement>("[data-rebuild]")) {
  button.onclick = async () => {
    const label = button.querySelector("span")!;
    const { watermark, photos } = (await fetch(button.dataset.rebuild!).then((r) => r.json())) as {
      watermark: Watermark;
      photos: { id: string; album: string; name: string; watermark: boolean; cloud: boolean }[];
    };
    if (!photos.length) return location.reload();
    const logo =
      watermark.logo && photos.some((p) => p.watermark) ? await loadImage(watermark.logo) : undefined;
    const failed: string[] = [];
    let done = 0;
    let cloud = true; // until Cloudflare says its allowance is used up or it's unavailable
    button.disabled = true;
    onbeforeunload = () => true;
    const report = () => (label.textContent = `Rebuilding ${done} of ${photos.length}…`);
    /** True when Cloudflare rebuilt the photo; false means the browser should. */
    const onCloudflare = async (base: string) => {
      const res = await fetch(`${base}/rebuild`, { method: "POST" });
      if (res.ok) return true;
      const { fallback, message } = await res
        .json()
        .catch(() => ({}) as { fallback?: string; message?: string });
      if (fallback !== "error") cloud = false;
      console.warn(`Rebuilding in the browser instead (${fallback ?? res.status})`, message ?? "");
      return false;
    };
    report();
    const queue = [...photos];
    const worker = async () => {
      for (let p; (p = queue.shift());) {
        try {
          const base = `/admin/albums/${p.album}/photos/${p.id}`;
          if (cloud && p.cloud && (await onCloudflare(base))) {
            done++;
            report();
            continue;
          }
          const original = await fetch(`${base}/o`).then((r) => (ok(r), r.blob()));
          const bitmap = await createImageBitmap(original);
          const { display, files } = await renderAll(
            bitmap,
            p.watermark ? { ...watermark, image: logo } : undefined,
          );
          bitmap.close();
          await Promise.all(Object.entries(files).map(([kind, blob]) => put(base, kind, blob)));
          await post(`${base}/rebuilt`, {
            web_size: display.size,
            web_crc: await crc32Blob(display),
            web_type: display.type,
          });
        } catch (error) {
          console.error(p.name, error);
          failed.push(p.name);
        }
        done++;
        report();
      }
    };
    await Promise.all([worker(), worker()]);
    onbeforeunload = null;
    if (failed.length) alert(`These photos could not be rebuilt:\n${failed.join("\n")}`);
    location.reload();
  };
}

const ok = (res: Response) => {
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
};

/** Downscales to fit `max` pixels on the long edge, optionally stamping the watermark. */
async function render(source: ImageBitmap, max: number, watermark?: Stamp) {
  const scale = Math.min(1, max / Math.max(source.width, source.height));
  const canvas = new OffscreenCanvas(Math.round(source.width * scale), Math.round(source.height * scale));
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  if (watermark) stamp(ctx, canvas.width, canvas.height, watermark);
  const webp = await canvas.convertToBlob({ type: "image/webp", quality: 0.85 });
  // Browsers that can't encode WebP silently return PNG; fall back to JPEG instead.
  return webp.type === "image/webp" ? webp : canvas.convertToBlob({ type: "image/jpeg", quality: 0.88 });
}

function stamp(
  ctx: OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  wm: Watermark & { image?: HTMLImageElement },
) {
  const width = (w * wm.size) / 100;
  const margin = Math.min(w, h) * 0.03;
  ctx.globalAlpha = wm.opacity;
  ctx.shadowColor = "rgb(0 0 0 / 0.4)";
  ctx.shadowBlur = width / 60;
  let height: number;
  if (wm.image) height = (width * wm.image.naturalHeight) / wm.image.naturalWidth;
  else {
    ctx.font = "600 100px Georgia, serif";
    const size = (100 * width) / ctx.measureText(wm.text).width;
    ctx.font = `600 ${size}px Georgia, serif`;
    height = size;
  }
  const x = wm.position === "center" ? (w - width) / 2 : w - width - margin;
  const y = wm.position === "center" ? (h - height) / 2 : h - height - margin;
  if (wm.image) ctx.drawImage(wm.image, x, y, width, height);
  else {
    ctx.fillStyle = "#fff";
    ctx.textBaseline = "top";
    ctx.fillText(wm.text, x, y);
  }
  ctx.globalAlpha = 1;
}

/** The photo's average colour, shown as a placeholder while its thumbnail loads. */
function average(bitmap: ImageBitmap) {
  const ctx = new OffscreenCanvas(1, 1).getContext("2d")!;
  ctx.drawImage(bitmap, 0, 0, 1, 1);
  const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((n) => n!.toString(16).padStart(2, "0")).join("")}`;
}

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
