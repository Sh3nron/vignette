/** Which Vignette this is, and whether a newer stable release has been published. */
import { isDev, isStable, newer } from "./semver.ts";

declare const __VERSION__: string;
declare const __COMMIT__: string;

/** From package.json at build time; vite.config.ts stamps it in. */
export const version = __VERSION__;
/** The commit it was built from, when the build knew it. */
export const commit = __COMMIT__;
/** Which kind of build this is: a stable release, a release candidate, or development code from main. */
export const channel: "stable" | "candidate" | "development" = isStable(version)
  ? "stable"
  : isDev(version)
    ? "development"
    : "candidate";

/** Where releases come from. Copies made with the Deploy button still update from here. */
export const upstream = "https://github.com/Sh3nron/vignette";
const api = "https://api.github.com/repos/Sh3nron/vignette/releases/latest";

export interface Release {
  version: string;
  url: string;
  notes: string;
  published?: string;
}

export type UpdateCheck = { latest: Release; available: boolean } | { error: string };

// Cache answers at the edge for an hour, but never cache a failure.
const cf = { cacheEverything: true, cacheTtlByStatus: { "200-299": 3600, "400-599": 0 } };

/**
 * The newest stable release. GitHub's "latest release" never includes drafts or prereleases,
 * so release candidates and development builds are never offered as updates. When the API is
 * rate limited (it allows 60 calls an hour per address), the release page's redirect still
 * gives the version, just without notes.
 */
export async function checkForUpdates(): Promise<UpdateCheck> {
  try {
    const res = await fetch(api, {
      headers: { accept: "application/vnd.github+json", "user-agent": "Vignette update check" },
      cf,
    });
    let latest: Release | undefined;
    if (res.ok) {
      const r = await res.json<{
        tag_name: string;
        html_url: string;
        body?: string;
        published_at?: string;
      }>();
      latest = {
        version: r.tag_name.replace(/^v/, ""),
        url: r.html_url,
        notes: (r.body ?? "").trim(),
        published: r.published_at,
      };
    } else if (res.status === 404) {
      return { error: "No stable release has been published on GitHub yet, or the repository is private." };
    } else {
      latest = await fromReleasePage();
      if (!latest) return { error: `GitHub answered ${res.status} ${res.statusText}. Try again later.` };
    }
    return { latest, available: newer(latest.version, version) };
  } catch (error) {
    return { error: `Couldn't reach GitHub: ${error instanceof Error ? error.message : String(error)}` };
  }
}

async function fromReleasePage(): Promise<Release | undefined> {
  const res = await fetch(`${upstream}/releases/latest`, { redirect: "manual", cf });
  const tag = /\/releases\/tag\/(v[^/?#]+)$/.exec(res.headers.get("location") ?? "")?.[1];
  return tag ? { version: tag.slice(1), url: `${upstream}/releases/tag/${tag}`, notes: "" } : undefined;
}

/** Shell commands that bring a copy of the repository to a release and deploy it. */
export const updateCommands = (release: string) =>
  [`git pull ${upstream} v${release}`, "vp install", "vp run deploy"].join("\n");

/** What to paste into a coding agent working in the photographer's copy of the repository. */
export const agentPrompt = (release: string) =>
  [
    `Update this Vignette installation from ${version} to the stable release ${release}.`,
    `Upstream is ${upstream}. Use the release tag v${release}, never the main branch: main is unreleased development code.`,
    "In this repository:",
    `1. Run \`git pull ${upstream} v${release}\`. Keep wrangler.local.jsonc and any intentional local changes when resolving conflicts.`,
    "2. Run `vp install`, then `vp check` and `vp test`, and fix anything they report.",
    "3. Deploy with `vp run deploy`, or push if Cloudflare builds this repository on push.",
    "Database migrations apply themselves on the Worker's first request after the deploy.",
    "Afterwards, open /admin/settings/diagnostics and confirm every check passes. If Settings lists photos to rebuild, rebuild them there.",
  ].join("\n");
