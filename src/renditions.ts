/**
 * How every photo is stored, shared by the upload code in the browser and by the Worker.
 *
 * When renditions change (a new size, a different encoder setting), bump `version`. Photos made
 * with an older version are then listed under Settings → Photos, where one click rebuilds them
 * from their originals, and Diagnostics flags them until that's done.
 *
 *   1  thumbnail (t) and web size (d)
 *   2  adds the high-resolution rendition (h) for photos larger than the web size
 */
export const renditions = { version: 2, thumb: 800, web: 2048, hd: 3200 };

/** Whether a photo has the high-resolution rendition. */
export const hasHd = (p: { rv: number; width: number; height: number }) =>
  p.rv >= 2 && Math.max(p.width, p.height) > renditions.web;
