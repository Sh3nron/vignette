/**
 * Rebuilding a photo's renditions on Cloudflare with the Images binding, so the admin's browser
 * doesn't have to download the original. Uploads still render in the browser, which has the file
 * open already and costs nothing. When Cloudflare can't do a photo, the browser does it instead.
 */
import { env } from "cloudflare:workers";
import { crc32 } from "./crc32.ts";
import type { Photo } from "./db.ts";
import { renditions } from "./renditions.ts";

/** The Images binding's input limit. */
export const cloudLimit = 20e6;
/** Unique transformations included each month, on every plan. */
export const freeOps = 5000;

/** What rebuilding the outdated photos would take, as Settings → Photos shows it. */
export interface RebuildPlan {
  total: number;
  binding: boolean; // the Images binding is configured
  cloud: number; // photos Cloudflare can rebuild
  ops: number; // image operations those need
  used: number; // operations Vignette used this month
  free: number;
  browser: number; // photos the browser must rebuild
  bytes: number; // their originals' total size, downloaded by the browser
}

export type Rebuildable = Pick<Photo, "id" | "album_id" | "width" | "height" | "size"> & {
  watermark: number;
};

/**
 * Why a photo must be rebuilt in the browser, or undefined when Cloudflare can do it. Albums
 * with a burned-in watermark always use the browser: its stamp() is the one proven to draw the
 * watermark, and a rebuild that silently dropped it would expose unwatermarked photos.
 */
export function cloudBlocker(p: Rebuildable) {
  if (!(env as Partial<Env>).IMAGES) return "no-binding";
  if (p.size > cloudLimit) return "too-large";
  if (p.watermark === 2) return "watermark";
  return undefined;
}

/** The renditions a photo gets, longest edge in pixels, as in the browser's upload code. */
const sizesFor = (p: { width: number; height: number }) => ({
  t: renditions.thumb,
  d: renditions.web,
  ...(Math.max(p.width, p.height) > renditions.web && { h: renditions.hd }),
});

/** Image operations a rebuild uses: one per rendition. */
export const opsFor = (p: { width: number; height: number }) => Object.keys(sizesFor(p)).length;

/** This calendar month's operations, as Vignette has counted them (UTC, like Cloudflare's billing). */
export const opsKey = () => `ops:${new Date().toISOString().slice(0, 7)}`;

/**
 * Remakes every rendition from the original, as render() in admin.ts does, and stores them only
 * once all have succeeded.
 */
export async function rebuildOnCloudflare(p: Rebuildable) {
  const key = (kind: string) => `a/${p.album_id}/${p.id}/${kind}`;
  const files: Record<string, Uint8Array> = {};
  for (const [kind, max] of Object.entries(sizesFor(p))) {
    // Each rendition streams the original from R2 again, so the Worker never holds it in memory.
    const original = await env.BUCKET.get(key("o"));
    if (!original) throw new Error("The original is missing from R2.");
    const scale = Math.min(1, max / Math.max(p.width, p.height));
    const [w, h] = [Math.round(p.width * scale), Math.round(p.height * scale)];
    const result = await env.IMAGES.input(original.body)
      .transform({ width: w, height: h, fit: "scale-down" })
      .output({ format: "image/webp", quality: 85 });
    files[kind] = new Uint8Array(await new Response(result.image()).arrayBuffer());
  }
  await Promise.all(
    Object.entries(files).map(([kind, bytes]) =>
      env.BUCKET.put(key(kind), bytes, { httpMetadata: { contentType: "image/webp" } }),
    ),
  );
  return {
    web_size: files.d!.length,
    web_crc: crc32(files.d!),
    web_type: "image/webp",
    ops: Object.keys(files).length,
  };
}
