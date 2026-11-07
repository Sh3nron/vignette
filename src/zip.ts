/**
 * Streaming, uncompressed (stored) ZIP writer with Zip64 support.
 *
 * Photos are already compressed, so we store them as-is. Each file's CRC-32 and size were
 * computed in the browser at upload time, which means the Worker never touches a single byte
 * of image data: R2 bodies are piped straight through, and the archive's exact length is known
 * up front so browsers can show real download progress.
 */
export interface ZipEntry {
  name: string;
  size: number;
  crc: number;
  open: () => Promise<ReadableStream | null | undefined>;
}

interface Planned extends ZipEntry {
  path: Uint8Array;
  offset: number;
  zip64: boolean;
}

export interface ZipPlan {
  files: Planned[];
  directoryOffset: number;
  directorySize: number;
  zip64: boolean;
  length: number;
}

const MAX = 0xffffffff;
const enc = new TextEncoder();

export function planZip(entries: ZipEntry[]): ZipPlan {
  let offset = 0;
  const files = entries.map((entry) => {
    const path = enc.encode(entry.name);
    const zip64 = entry.size >= MAX || offset >= MAX;
    const file = { ...entry, path, offset, zip64 };
    offset += 30 + path.length + (zip64 ? 20 : 0) + entry.size;
    return file;
  });
  const directorySize = files.reduce((n, f) => n + 46 + f.path.length + (f.zip64 ? 28 : 0), 0);
  const zip64 = offset >= MAX || files.length >= 0xffff;
  return {
    files,
    directoryOffset: offset,
    directorySize,
    zip64,
    length: offset + directorySize + (zip64 ? 76 : 0) + 22,
  };
}

export async function writeZip(plan: ZipPlan, out: WritableStream, date = new Date()) {
  const stamp =
    (((date.getFullYear() - 1980) << 25) |
      ((date.getMonth() + 1) << 21) |
      (date.getDate() << 16) |
      (date.getHours() << 11) |
      (date.getMinutes() << 5) |
      (date.getSeconds() >> 1)) >>>
    0;
  for (const file of plan.files) {
    await write(out, header(file, stamp, false));
    const body = await file.open();
    if (!body) throw new Error(`Missing ${file.name}`);
    await body.pipeTo(out, { preventClose: true });
  }
  await write(out, ...plan.files.map((f) => header(f, stamp, true)), end(plan));
  await out.close();
}

async function write(out: WritableStream, ...chunks: Uint8Array[]) {
  const writer = out.getWriter();
  for (const chunk of chunks) await writer.write(chunk);
  writer.releaseLock();
}

function bytes(size: number) {
  const buf = new Uint8Array(size);
  const view = new DataView(buf.buffer);
  let at = 0;
  const step = (n: number) => (at += n) - n;
  return {
    buf,
    u16: (n: number) => view.setUint16(step(2), n, true),
    u32: (n: number) => view.setUint32(step(4), n, true),
    u64: (n: number) => view.setBigUint64(step(8), BigInt(n), true),
    raw: (b: Uint8Array) => buf.set(b, step(b.length)),
  };
}

/** Local file header, or its central directory twin. */
function header(f: Planned, stamp: number, central: boolean) {
  const extra = f.zip64 ? (central ? 28 : 20) : 0;
  const b = bytes((central ? 46 : 30) + f.path.length + extra);
  b.u32(central ? 0x02014b50 : 0x04034b50);
  if (central) b.u16(45); // made by: ZIP 4.5
  b.u16(f.zip64 ? 45 : 20); // version needed
  b.u16(0x0800); // flags: UTF-8 names
  b.u16(0); // method: stored
  b.u32(stamp);
  b.u32(f.crc);
  b.u32(f.zip64 ? MAX : f.size); // compressed size
  b.u32(f.zip64 ? MAX : f.size); // uncompressed size
  b.u16(f.path.length);
  b.u16(extra);
  if (central) {
    b.u16(0); // comment length
    b.u16(0); // disk number
    b.u16(0); // internal attributes
    b.u32(0); // external attributes
    b.u32(f.zip64 ? MAX : f.offset);
  }
  b.raw(f.path);
  if (f.zip64) {
    b.u16(0x0001);
    b.u16(extra - 4);
    b.u64(f.size);
    b.u64(f.size);
    if (central) b.u64(f.offset);
  }
  return b.buf;
}

function end(plan: ZipPlan) {
  const count = plan.files.length;
  const b = bytes((plan.zip64 ? 76 : 0) + 22);
  if (plan.zip64) {
    b.u32(0x06064b50); // Zip64 end of central directory record
    b.u64(44);
    b.u16(45);
    b.u16(45);
    b.u32(0);
    b.u32(0);
    b.u64(count);
    b.u64(count);
    b.u64(plan.directorySize);
    b.u64(plan.directoryOffset);
    b.u32(0x07064b50); // Zip64 locator
    b.u32(0);
    b.u64(plan.directoryOffset + plan.directorySize);
    b.u32(1);
  }
  b.u32(0x06054b50);
  b.u16(0);
  b.u16(0);
  b.u16(plan.zip64 ? 0xffff : count);
  b.u16(plan.zip64 ? 0xffff : count);
  b.u32(plan.zip64 ? MAX : plan.directorySize);
  b.u32(plan.zip64 ? MAX : plan.directoryOffset);
  b.u16(0);
  return b.buf;
}
