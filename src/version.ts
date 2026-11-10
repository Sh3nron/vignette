/** Which Vignette this is, and whether a newer one has been published. */

declare const __VERSION__: string;
declare const __COMMIT__: string;

/** From package.json at build time; vite.config.ts stamps it in. */
export const version = __VERSION__;
/** The commit it was built from, when the build knew it. */
export const commit = __COMMIT__;

/** Where releases come from. Forks and copies still update from here. */
export const upstream = "https://github.com/Sh3nron/vignette";
const latestManifest = "https://raw.githubusercontent.com/Sh3nron/vignette/main/package.json";

/** Whether version `a` is newer than `b`, comparing dotted numbers ("1.10.0" > "1.9.2"). */
export function newer(a: string, b: string) {
  const [x, y] = [a, b].map((v) => v.split(/[.+-]/).map((n) => Number.parseInt(n, 10) || 0));
  for (let i = 0; i < Math.max(x!.length, y!.length); i++) {
    const d = (x![i] ?? 0) - (y![i] ?? 0);
    if (d) return d > 0;
  }
  return false;
}

export type UpdateCheck = { latest: string; available: boolean } | { error: string };

/** Reads the newest published version. Cached at the edge for an hour, so checking is cheap. */
export async function checkForUpdates(): Promise<UpdateCheck> {
  try {
    const res = await fetch(latestManifest, {
      headers: { "user-agent": "Vignette update check" },
      cf: { cacheTtl: 3600, cacheEverything: true },
    });
    if (res.status === 404)
      return {
        error: `GitHub has no public copy of Vignette at ${upstream}. It may be private or have moved.`,
      };
    if (!res.ok) return { error: `GitHub answered ${res.status} ${res.statusText}.` };
    const { version: latest } = await res.json<{ version?: string }>();
    if (typeof latest !== "string") return { error: "GitHub's copy of package.json has no version." };
    return { latest, available: newer(latest, version) };
  } catch (error) {
    return { error: `Couldn't reach GitHub: ${error instanceof Error ? error.message : String(error)}` };
  }
}

/** What to paste into a coding agent working in the photographer's copy of the repository. */
export const agentPrompt = (latest: string) =>
  [
    `Update this Vignette installation from ${version} to ${latest}.`,
    `Upstream is ${upstream} (branch main). In this repository:`,
    "1. Merge upstream main into the current branch. Keep wrangler.local.jsonc and any intentional local changes.",
    "2. Run `vp install`, then `vp check` and `vp test`, and fix anything they report.",
    "3. Deploy with `vp run deploy`, or push if Cloudflare builds this repository on push.",
    "Database migrations apply themselves on the Worker's first request after the deploy.",
    "Afterwards, open /admin/settings/diagnostics and confirm every check passes. If Settings lists photos to rebuild, rebuild them there.",
  ].join("\n");
