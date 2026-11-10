/**
 * Self-checks for people running their own Vignette: is every Cloudflare binding there and
 * working? Each check reports what's wrong in plain words, how to fix it and where the docs are.
 */
import { env } from "cloudflare:workers";
import type { Brand } from "./db.ts";
import { docs, emailError, isEmail, sendTest } from "./email.tsx";
import { freeOps, opsKey } from "./rebuild.ts";
import { renditions } from "./renditions.ts";

export type Status = "ok" | "warn" | "fail" | "skip";

export interface Check {
  name: string;
  status: Status;
  detail: string;
  fix?: string;
  links?: { label: string; url: string }[];
  ms?: number;
}

type Result = Omit<Check, "name" | "ms">;
const bindings = env as Partial<Env>;

/** Runs a check, timing it and turning any exception into a failure. */
async function run(name: string, check: () => Promise<Result>, onError: (e: Error) => Result) {
  const start = Date.now();
  try {
    return { name, ...(await check()), ms: Date.now() - start };
  } catch (error) {
    console.error(name, error);
    return { name, ...onError(error as Error), ms: Date.now() - start };
  }
}

const database = () =>
  run(
    "Database (D1)",
    async () => {
      if (!bindings.DB)
        return {
          status: "fail",
          detail: "There is no D1 binding named DB.",
          fix: 'Add "d1_databases": [{ "binding": "DB" }] to wrangler.jsonc and redeploy.',
          links: [{ label: "D1 get started", url: docs.d1 }],
        };
      const { results } = await bindings.DB.prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table'",
      ).all<{
        name: string;
      }>();
      const missing = ["kv", "clients", "albums", "photos"].filter((t) => !results.some((r) => r.name === t));
      if (missing.length)
        return {
          status: "fail",
          detail: `Tables missing: ${missing.join(", ")}.`,
          fix: "Run the statements in schema.sql against the database (they are idempotent): wrangler d1 execute DB --remote --file schema.sql (add --config wrangler.local.jsonc if the database ID is kept there)",
        };
      const counts = await bindings.DB.prepare(
        "SELECT (SELECT COUNT(*) FROM albums) AS albums, (SELECT COUNT(*) FROM photos) AS photos",
      ).first<{ albums: number; photos: number }>();
      return { status: "ok", detail: `${counts?.albums ?? 0} albums and ${counts?.photos ?? 0} photos.` };
    },
    (e) => ({
      status: "fail",
      detail: e.message,
      fix: "Check that the D1 database bound as DB exists in this account.",
      links: [{ label: "D1 get started", url: docs.d1 }],
    }),
  );

const storage = () =>
  run(
    "Photo storage (R2)",
    async () => {
      if (!bindings.BUCKET)
        return {
          status: "fail",
          detail: "There is no R2 binding named BUCKET, so photos can't be uploaded or shown.",
          fix: 'Add "r2_buckets": [{ "binding": "BUCKET" }] to wrangler.jsonc and redeploy.',
          links: [{ label: "R2 get started", url: docs.r2 }],
        };
      const key = "diagnostics/probe";
      const body = crypto.randomUUID();
      await bindings.BUCKET.put(key, body);
      const read = await (await bindings.BUCKET.get(key))?.text();
      await bindings.BUCKET.delete(key);
      if (read !== body)
        return { status: "fail", detail: "A test file was written but couldn't be read back." };
      return { status: "ok", detail: "Wrote, read and deleted a test file." };
    },
    (e) => ({
      status: "fail",
      detail: e.message,
      fix: "Make sure R2 is enabled for this Cloudflare account (R2 Object Storage in the dashboard) and that the bucket bound as BUCKET exists.",
      links: [{ label: "R2 get started", url: docs.r2 }],
    }),
  );

/** Spot-checks that the most recent photos still have all three files in R2. */
const files = () =>
  run(
    "Photo files",
    async () => {
      const { results } = await bindings
        .DB!.prepare("SELECT id, album_id FROM photos ORDER BY rowid DESC LIMIT 10")
        .all<{ id: string; album_id: string }>();
      if (!results.length) return { status: "skip", detail: "No photos uploaded yet." };
      const keys = results.flatMap((p) => ["o", "d", "t"].map((k) => `a/${p.album_id}/${p.id}/${k}`));
      const heads = await Promise.all(keys.map((k) => bindings.BUCKET!.head(k)));
      const missing = keys.filter((_, i) => !heads[i]);
      if (!missing.length)
        return { status: "ok", detail: `The ${results.length} newest photos have all of their files.` };
      return {
        status: "warn",
        detail: `${missing.length} of ${keys.length} files are missing, e.g. ${missing.slice(0, 3).join(", ")}.`,
        fix: "Those photos were probably interrupted mid-upload. Delete them in the album and upload them again.",
      };
    },
    (e) => ({ status: "skip", detail: `Skipped: ${e.message}` }),
  );

/** Photos made by an older version of Vignette's renditions, which Settings can rebuild. */
const outdated = () =>
  run(
    "Photo renditions",
    async () => {
      const row = await bindings
        .DB!.prepare("SELECT COUNT(*) AS n FROM photos WHERE rv < ?")
        .bind(renditions.version)
        .first<{ n: number }>();
      const n = row?.n ?? 0;
      if (!n)
        return {
          status: "ok",
          detail: `Every photo has the current renditions (version ${renditions.version}).`,
        };
      return {
        status: "warn",
        detail: `${n} ${n === 1 ? "photo was" : "photos were"} made by an older version, without the newest renditions.`,
        fix: "Open Settings → Photos and press Rebuild. The admin's browser remakes them from the originals.",
      };
    },
    (e) => ({ status: "skip", detail: `Skipped: ${e.message}` }),
  );

/** A 1×1 PNG, for asking the Images binding about an image (free: info() isn't billed). */
const pixel = () =>
  Uint8Array.from(
    atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC"),
    (c) => c.charCodeAt(0),
  );

const imageService = () =>
  run(
    "Image processing (Images)",
    async () => {
      if (!bindings.IMAGES)
        return {
          status: "skip",
          detail: "Not set up, so photo rebuilds run in the admin's browser.",
          fix: 'Optional: add "images": { "binding": "IMAGES" } to wrangler.jsonc and redeploy to rebuild photos on Cloudflare.',
          links: [{ label: "Images binding", url: docs.imagesBinding }],
        };
      await bindings.IMAGES.info(new Blob([pixel()]).stream());
      const used = Number(
        (await bindings.DB!.prepare("SELECT v FROM kv WHERE k = ?").bind(opsKey()).first<{ v: string }>())
          ?.v ?? 0,
      );
      return {
        status: "ok",
        detail: `Photo rebuilds run on Cloudflare. Vignette has used ${used} of ${freeOps} free image operations this month.`,
      };
    },
    (e) => {
      const code = (e as Error & { code?: number }).code;
      return {
        status: "warn",
        detail: code ? `${code}: ${e.message}` : e.message,
        fix:
          code === 9432
            ? "This account is on legacy Images billing, which doesn't include the binding. Switch to the Images subscription in the dashboard, or leave it: rebuilds fall back to the browser."
            : "Rebuilds fall back to the admin's browser until this works.",
        links: [{ label: "Images binding", url: docs.imagesBinding }],
      };
    },
  );

const cache = (origin: string) =>
  run(
    "Edge cache",
    async () => {
      const host = new URL(origin).hostname;
      if (host.endsWith(".workers.dev"))
        return {
          status: "warn",
          detail: "The Cache API doesn't work on workers.dev, so every image is read from R2.",
          fix: "Add a custom domain to the Worker (Workers & Pages → vignette → Settings → Domains & Routes).",
          links: [{ label: "Custom domains", url: docs.customDomains }],
        };
      const key = new Request(`${origin}/__cache/diagnostics`);
      await caches.default.put(key, new Response("ok", { headers: { "cache-control": "max-age=60" } }));
      const hit = await caches.default.match(key);
      await caches.default.delete(key);
      if (!hit && host !== "localhost")
        return {
          status: "warn",
          detail: "A test entry wasn't cached, so images are read from R2 on every view.",
          fix: "Serve Vignette from a custom domain on a zone in this account.",
          links: [{ label: "Custom domains", url: docs.customDomains }],
        };
      return { status: "ok", detail: "Thumbnails and web images are cached at the edge." };
    },
    (e) => ({ status: "warn", detail: e.message }),
  );

const limiter = () =>
  run(
    "Rate limiting",
    async () => {
      if (!bindings.LIMITER)
        return {
          status: "fail",
          detail: "There is no rate limiting binding named LIMITER, so sign-in and album passwords fail.",
          fix: 'Add the "ratelimits" entry for LIMITER from the repository\'s wrangler.jsonc and redeploy.',
          links: [{ label: "Rate limiting binding", url: docs.rateLimit }],
        };
      await bindings.LIMITER.limit({ key: "diagnostics" });
      return { status: "ok", detail: "Password guesses are limited to 10 a minute per visitor." };
    },
    (e) => ({
      status: "fail",
      detail: e.message,
      links: [{ label: "Rate limiting binding", url: docs.rateLimit }],
    }),
  );

const emailSetup = (brand: Brand) =>
  run(
    "Email setup",
    async () => {
      if (!bindings.EMAIL)
        return {
          status: "fail",
          detail: "There is no send_email binding named EMAIL.",
          fix: 'Add "send_email": [{ "name": "EMAIL" }] to wrangler.jsonc and redeploy.',
          links: [{ label: "Email Sending Workers API", url: docs.emailBinding }],
        };
      if (!isEmail(brand.sender))
        return {
          status: "warn",
          detail: brand.sender ? `"${brand.sender}" isn't a valid address.` : "No sender address is set.",
          fix: "Set Settings → Email → Sender address to an address on a domain onboarded to Cloudflare Email Sending, such as gallery@yourstudio.com.",
          links: [{ label: "Set up Email Sending", url: docs.emailStart }],
        };
      if (!brand.email)
        return {
          status: "warn",
          detail: `Emails come from ${brand.sender}, but there's no contact email, so client replies go nowhere.`,
          fix: "Set Settings → Brand → Contact email.",
        };
      return { status: "ok", detail: `Emails come from ${brand.sender}; replies go to ${brand.email}.` };
    },
    (e) => ({ status: "fail", detail: e.message }),
  );

const delivery = (brand: Brand, to?: string) =>
  run(
    "Email delivery",
    async () => {
      if (!to) return { status: "skip", detail: "Send a test email to check delivery." };
      if (!isEmail(to)) return { status: "fail", detail: `"${to}" isn't a valid address.` };
      if (!bindings.EMAIL || !isEmail(brand.sender))
        return { status: "skip", detail: "Fix email setup first." };
      await sendTest(brand, to);
      return { status: "ok", detail: `Test email sent to ${to}. Check that inbox, including spam.` };
    },
    (e) => {
      const { code, message, fix } = emailError(e);
      return {
        status: "fail",
        detail: code ? `${code}: ${message}` : message,
        fix,
        links: [
          { label: "Set up Email Sending", url: docs.emailStart },
          { label: "Onboard a domain", url: docs.emailDomains },
          { label: "Error codes", url: docs.emailErrors },
        ],
      };
    },
  );

export const diagnose = (opts: { origin: string; brand: Brand; testTo?: string }) =>
  Promise.all([
    database(),
    storage(),
    files(),
    outdated(),
    cache(opts.origin),
    limiter(),
    imageService(),
    emailSetup(opts.brand),
    delivery(opts.brand, opts.testTo),
  ]);

const marks: Record<Status, string> = { ok: "PASS", warn: "WARN", fail: "FAIL", skip: "SKIP" };

/** A Markdown report to paste into a coding agent, with enough context to act on it. */
export function report(checks: Check[], origin: string) {
  const problems = checks.filter((c) => c.status === "fail" || c.status === "warn");
  return [
    "# Vignette diagnostics",
    "",
    `Instance: ${origin}`,
    `Run at: ${new Date().toISOString()}`,
    "",
    "Vignette is a single Cloudflare Worker (Hono, server-rendered JSX) for client photo galleries. Source: https://github.com/Sh3nron/vignette (or a fork of it). It uses these bindings, declared in wrangler.jsonc: DB (D1), BUCKET (R2), EMAIL (send_email, Cloudflare Email Sending) and LIMITER (Workers Rate Limiting). Settings such as the email sender address are stored in D1 and edited at /admin/settings.",
    "",
    problems.length
      ? `Please fix the ${problems.length === 1 ? "problem" : `${problems.length} problems`} below. Prefer Cloudflare configuration (dashboard, wrangler.jsonc, DNS) over code changes, and explain any step I need to do myself in the dashboard.`
      : "Every check passed.",
    "",
    "## Results",
    "",
    ...checks.flatMap((c) => [
      `- [${marks[c.status]}] ${c.name}: ${c.detail}${c.ms === undefined ? "" : ` (${c.ms} ms)`}`,
      ...(c.fix ? [`  - Fix: ${c.fix}`] : []),
      ...(c.links ?? []).map((l) => `  - Docs: ${l.label}: ${l.url}`),
    ]),
  ].join("\n");
}
