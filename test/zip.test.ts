import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vite-plus/test";
import { crc32 } from "../src/client/crc32.ts";
import { planZip, writeZip } from "../src/zip.ts";

const file = (name: string, data: Uint8Array<ArrayBuffer>) => ({
  name,
  size: data.length,
  crc: crc32(data),
  open: async () => new Blob([data]).stream(),
});

test("crc32 matches the standard check value", () => {
  expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
});

test("streams a valid archive of exactly the planned length", async () => {
  const photo = Uint8Array.from({ length: 200_000 }, (_, i) => (i * 7919) % 251);
  const plan = planZip([
    file("hello.txt", new TextEncoder().encode("Hello from the edge")),
    file("Café – 01.jpg", photo),
  ]);
  const { readable, writable } = new TransformStream();
  const [bytes] = await Promise.all([new Response(readable).bytes(), writeZip(plan, writable)]);
  expect(bytes.length).toBe(plan.length);

  const path = join(mkdtempSync(join(tmpdir(), "vignette-")), "album.zip");
  writeFileSync(path, bytes);
  expect(execFileSync("unzip", ["-t", path]).toString()).toContain("No errors detected");
  expect(execFileSync("unzip", ["-p", path, "hello.txt"]).toString()).toBe("Hello from the edge");
  // Names are flagged UTF-8 (bit 11), which macOS, Windows, 7-Zip and Python honour.
  expect(Buffer.from(bytes).includes("Café – 01.jpg")).toBe(true);
});

test("switches to Zip64 past 4 GiB", () => {
  const huge = { name: "big.tif", size: 5e9, crc: 0, open: async () => null };
  const plan = planZip([huge, { ...huge, name: "after.tif" }]);
  expect(plan.zip64).toBe(true);
  expect(plan.files.map((f) => f.zip64)).toEqual([true, true]);
  expect(plan.length).toBe(1e10 + (30 + 7 + 20) + (30 + 9 + 20) + (46 + 7 + 28) + (46 + 9 + 28) + 76 + 22);
});
