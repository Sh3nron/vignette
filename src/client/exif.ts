export interface Exif {
  camera?: string;
  lens?: string;
  taken?: string;
  shutter?: string;
  aperture?: string;
  iso?: string;
  focal?: string;
}

/**
 * Reads the few EXIF fields shown in the gallery's info panel from the start of a JPEG.
 * GPS and serial numbers are deliberately never read, so they can't leak to visitors.
 */
export function readExif(buffer: ArrayBuffer): Exif {
  try {
    const view = new DataView(buffer);
    if (view.getUint16(0) !== 0xffd8) return {};
    for (let at = 2; at + 10 < view.byteLength; at += 2 + view.getUint16(at + 2)) {
      const marker = view.getUint16(at);
      if (marker === 0xffe1 && view.getUint32(at + 4) === 0x45786966) return parse(view, at + 10);
      if (marker === 0xffda) break; // image data starts; no EXIF
    }
  } catch {
    // Truncated or malformed metadata is common; the photo is still fine without it.
  }
  return {};
}

function parse(view: DataView, tiff: number): Exif {
  const little = view.getUint16(tiff) === 0x4949;
  const u16 = (at: number) => view.getUint16(tiff + at, little);
  const u32 = (at: number) => view.getUint32(tiff + at, little);
  const tags = new Map<number, string | number>();

  const readIfd = (at: number) => {
    for (let i = 0, count = u16(at); i < count; i++) {
      const entry = at + 2 + i * 12;
      const [tag, type, length] = [u16(entry), u16(entry + 2), u32(entry + 4)];
      const value = (type === 2 && length > 4) || type === 5 ? u32(entry + 8) : entry + 8;
      if (type === 2)
        tags.set(
          tag,
          String.fromCharCode(...new Uint8Array(view.buffer, tiff + value, length))
            .replace(/\0.*$/s, "")
            .trim(),
        );
      else if (type === 3) tags.set(tag, u16(value));
      else if (type === 4) tags.set(tag, u32(value));
      else if (type === 5) tags.set(tag, u32(value) / u32(value + 4));
    }
  };
  readIfd(u32(4));
  if (tags.has(0x8769)) readIfd(tags.get(0x8769) as number);

  const text = (tag: number) => tags.get(tag) as string | undefined;
  const num = (tag: number) => tags.get(tag) as number | undefined;
  const make = text(0x010f) ?? "";
  const model = text(0x0110) ?? "";
  const shutter = num(0x829a);
  const aperture = num(0x829d);
  const iso = num(0x8827);
  const focal = num(0x920a);
  const taken = text(0x9003);
  const exif: Exif = {
    camera: model.startsWith(make) ? model : `${make} ${model}`.trim(),
    lens: text(0xa434),
    taken: taken?.replace(/^(\d+):(\d+):(\d+) /, "$1-$2-$3T"),
    shutter: shutter
      ? shutter >= 1
        ? `${+shutter.toFixed(1)}s`
        : `1/${Math.round(1 / shutter)}s`
      : undefined,
    aperture: aperture ? `ƒ/${+aperture.toFixed(1)}` : undefined,
    iso: iso ? `ISO ${iso}` : undefined,
    focal: focal ? `${Math.round(focal)}mm` : undefined,
  };
  return Object.fromEntries(Object.entries(exif).filter(([, v]) => v)) as Exif;
}
