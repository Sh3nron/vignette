/**
 * Admin enhancements. Image processing happens here, in the photographer's browser: it makes
 * the thumbnail and web-size renditions, burns in watermarks, reads EXIF and computes CRCs.
 * That leaves the Worker nothing to do but stream bytes into R2.
 */
import { crc32Blob } from "./crc32.ts";
import { readExif } from "./exif.ts";

interface Watermark {
  size: number;
  opacity: number;
  position: "center" | "corner";
  logo: string;
  text: string;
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
    const text = label.textContent;
    void navigator.clipboard.writeText(copy).then(() => {
      label.textContent = " Copied";
      setTimeout(() => (label.textContent = text), 1600);
    });
  }
});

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
    const { stack, css } = fontSelect.selectedOptions[0]!.dataset;
    if (css && !document.querySelector(`link[href="${css}"]`))
      document.head.append(Object.assign(document.createElement("link"), { rel: "stylesheet", href: css }));
    preview.style.fontFamily = stack!;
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

async function send(
  album: string,
  file: File,
  position: number,
  watermark?: Watermark & { image?: HTMLImageElement },
) {
  const id = crypto.randomUUID().replaceAll("-", "");
  const bitmap = await createImageBitmap(file);
  const display = await render(bitmap, 2048, watermark);
  const thumb = await render(bitmap, 800, watermark);
  // Big high-DPI screens get a sharper rendition, when the photo has the pixels for it.
  const hd = Math.max(bitmap.width, bitmap.height) > 2048 ? await render(bitmap, 3200, watermark) : undefined;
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
    hd: !!hd,
  };
  bitmap.close();

  const base = `/admin/albums/${album}/photos/${id}`;
  const put = (kind: string, body: Blob) =>
    fetch(`${base}/${kind}`, { method: "PUT", body, headers: { "content-type": body.type } }).then(ok);
  await Promise.all([put("o", file), put("d", display), put("t", thumb), hd && put("h", hd)]);
  await fetch(base, {
    method: "POST",
    body: JSON.stringify(meta),
    headers: { "content-type": "application/json" },
  }).then(ok);
}

const ok = (res: Response) => {
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
};

/** Downscales to fit `max` pixels on the long edge, optionally stamping the watermark. */
async function render(
  source: ImageBitmap,
  max: number,
  watermark?: Watermark & { image?: HTMLImageElement },
) {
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
