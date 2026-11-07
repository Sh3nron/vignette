const table = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

/** Incremental CRC-32 as used by ZIP. Pass the previous result to continue a stream. */
export function crc32(bytes: Uint8Array, crc = 0) {
  crc = ~crc;
  for (let i = 0; i < bytes.length; i++) crc = table[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  return ~crc >>> 0;
}

export async function crc32Blob(blob: Blob) {
  const reader = blob.stream().getReader();
  let crc = 0;
  for (let chunk; !(chunk = await reader.read()).done;) crc = crc32(chunk.value, crc);
  return crc;
}
