/**
 * Just enough semantic versioning for releases and the update check. Shared by the Worker and
 * scripts/release.ts, so it has no imports and no build-time constants.
 *
 *   1.2.0-dev    development builds from main (never offered as an update)
 *   1.2.0-rc.1   release candidates (GitHub prereleases, never offered as an update)
 *   1.2.0        stable releases
 */

export interface Version {
  major: number;
  minor: number;
  patch: number;
  pre: (string | number)[];
}

const pattern = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parse(text: string): Version | undefined {
  const m = pattern.exec(text.trim());
  if (!m) return undefined;
  const pre = m[4] ? m[4].split(".").map((id) => (/^\d+$/.test(id) ? Number(id) : id)) : [];
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]), pre };
}

/** Negative when a < b, positive when a > b, 0 when equal; prereleases sort below their release. */
export function compare(a: string, b: string) {
  const [x, y] = [parse(a), parse(b)];
  if (!x || !y) throw new Error(`Not a version: ${!x ? a : b}`);
  const core = x.major - y.major || x.minor - y.minor || x.patch - y.patch;
  if (core) return core;
  if (!x.pre.length || !y.pre.length) return y.pre.length - x.pre.length;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    if (typeof p === "number" && typeof q === "number") return p - q;
    if (typeof p === "number") return -1; // numeric identifiers sort below text ones
    if (typeof q === "number") return 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

export const newer = (a: string, b: string) => compare(a, b) > 0;

/** A stable release: no "-dev", no "-rc.1". */
export const isStable = (v: string) => parse(v)?.pre.length === 0;

/** A build from main between releases. */
export const isDev = (v: string) => parse(v)?.pre[0] === "dev";

/** The development version main moves to after releasing `v`: the next patch, marked -dev. */
export function nextDev(v: string) {
  const x = parse(v);
  if (!x) throw new Error(`Not a version: ${v}`);
  return `${x.major}.${x.minor}.${x.patch + 1}-dev`;
}
