import { expect, test } from "vite-plus/test";
import { readExif } from "../src/client/exif.ts";

/** Builds a JPEG whose APP1 segment holds a TIFF with the given IFD0 and Exif IFD entries. */
function jpeg(little: boolean, ifd0: Entry[], exif: Entry[]) {
  const tiff = new DataView(new ArrayBuffer(1024));
  let heap = 400; // out-of-line values live here
  tiff.setUint16(0, little ? 0x4949 : 0x4d4d);
  tiff.setUint16(2, 42, little);
  tiff.setUint32(4, 8, little);
  const writeIfd = (at: number, entries: Entry[]) => {
    tiff.setUint16(at, entries.length, little);
    entries.forEach(([tag, type, value], i) => {
      const e = at + 2 + i * 12;
      tiff.setUint16(e, tag, little);
      tiff.setUint16(e + 2, type, little);
      if (type === 2) {
        const text = new TextEncoder().encode(`${value as string}\0`);
        tiff.setUint32(e + 4, text.length, little);
        new Uint8Array(tiff.buffer).set(text, heap);
        tiff.setUint32(e + 8, heap, little);
        heap += text.length;
      } else if (type === 5) {
        const [n, d] = value as [number, number];
        tiff.setUint32(e + 4, 1, little);
        tiff.setUint32(heap, n, little);
        tiff.setUint32(heap + 4, d, little);
        tiff.setUint32(e + 8, heap, little);
        heap += 8;
      } else {
        tiff.setUint32(e + 4, 1, little);
        if (type === 3) tiff.setUint16(e + 8, value as number, little);
        else tiff.setUint32(e + 8, value as number, little);
      }
    });
  };
  writeIfd(8, [...ifd0, [0x8769, 4, 200]]);
  writeIfd(200, exif);
  const app1 = [0xff, 0xd8, 0xff, 0xe1, 0x04, 0x08, 0x45, 0x78, 0x69, 0x66, 0, 0];
  return new Uint8Array([...app1, ...new Uint8Array(tiff.buffer), 0xff, 0xda]).buffer;
}
type Entry = [tag: number, type: number, value: string | number | [number, number]];

const camera: Entry[] = [
  [0x010f, 2, "Canon"],
  [0x0110, 2, "Canon EOS R5"],
  [0x8825, 4, 999], // GPS IFD pointer: must be ignored
];
const settings: Entry[] = [
  [0x829a, 5, [1, 250]],
  [0x829d, 5, [28, 10]],
  [0x8827, 3, 400],
  [0x920a, 5, [85, 1]],
  [0x9003, 2, "2026:11:07 15:42:10"],
  [0xa434, 2, "RF 85mm F1.2 L USM"],
];
const expected = {
  camera: "Canon EOS R5",
  lens: "RF 85mm F1.2 L USM",
  taken: "2026-11-07T15:42:10",
  shutter: "1/250s",
  aperture: "ƒ/2.8",
  iso: "ISO 400",
  focal: "85mm",
};

test("reads little-endian (Intel) EXIF", () => {
  expect(readExif(jpeg(true, camera, settings))).toEqual(expected);
});

test("reads big-endian (Motorola) EXIF", () => {
  expect(readExif(jpeg(false, camera, settings))).toEqual(expected);
});

test("returns nothing for non-JPEG or truncated data", () => {
  expect(readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer)).toEqual({});
  expect(readExif(jpeg(true, camera, settings).slice(0, 40))).toEqual({});
});
