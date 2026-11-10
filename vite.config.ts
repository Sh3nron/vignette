import { execSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { cloudflare } from "@cloudflare/vite-plugin";
import jsonc from "jsonc-parser";
import { defineConfig } from "vite-plus";

/**
 * Settings for one instance (its database ID, bucket name, custom domain) live in a gitignored
 * wrangler.local.jsonc that holds only what differs, so a public fork never inherits them and
 * every new binding in wrangler.jsonc still reaches the instance. See "Your own settings" in
 * the README.
 */
const localConfig = "wrangler.local.jsonc";

/** Reads JSONC (comments and trailing commas allowed, as Wrangler accepts) and fails loudly on a typo. */
function readJsonc(path: string) {
  const errors: jsonc.ParseError[] = [];
  const value = jsonc.parse(readFileSync(path, "utf8"), errors, { allowTrailingComma: true });
  if (errors.length) {
    const [{ error, offset }] = errors;
    throw new Error(`${path} isn't valid JSONC: ${jsonc.printParseErrorCode(error)} at character ${offset}`);
  }
  return value as Record<string, unknown>;
}

/**
 * Lays the local settings over wrangler.jsonc. Binding lists merge entry by entry, matched on
 * the binding's name, so `[{ "binding": "DB", "database_id": "…" }]` only adds the ID.
 */
function withLocal(config: Record<string, unknown>) {
  if (!existsSync(localConfig)) return;
  for (const [field, value] of Object.entries(readJsonc(localConfig))) {
    const base = config[field];
    if (!Array.isArray(value) || !Array.isArray(base)) {
      config[field] = value;
      continue;
    }
    for (const entry of value as Record<string, unknown>[]) {
      const name = entry.binding ?? entry.name;
      const match = name && base.find((b: Record<string, unknown>) => (b.binding ?? b.name) === name);
      if (match) Object.assign(match, entry);
      else base.push(entry);
    }
  }
}

/**
 * The version the admin shows and checks for updates against: package.json's, plus the commit
 * it was built from (Cloudflare's builds say which; a local build asks git; neither is fine).
 */
function commit() {
  const sha = process.env.WORKERS_CI_COMMIT_SHA ?? process.env.GITHUB_SHA;
  if (sha) return sha.slice(0, 7);
  try {
    return execSync("git rev-parse --short=7 HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "";
  }
}

const { version } = JSON.parse(readFileSync("package.json", "utf8")) as { version: string };

export default defineConfig(({ mode }) => ({
  define: {
    __VERSION__: JSON.stringify(version),
    __COMMIT__: JSON.stringify(commit()),
  },
  // Unit tests are pure functions; only dev and build need the Workers runtime.
  // VIGNETTE_STATE keeps local data somewhere else, so end-to-end runs start from a blank install.
  plugins:
    mode === "test"
      ? []
      : [
          cloudflare({
            config: withLocal,
            persistState: process.env.VIGNETTE_STATE ? { path: process.env.VIGNETTE_STATE } : true,
          }),
        ],
  environments: {
    // Two tiny client scripts, served as static assets straight from the edge.
    client: {
      build: {
        rolldownOptions: {
          input: { gallery: "src/client/gallery.ts", admin: "src/client/admin.ts" },
          output: { entryFileNames: "[name].js" },
        },
      },
    },
  },
  fmt: {
    printWidth: 110,
    ignorePatterns: [".agents/**", ".claude/**", "skills-lock.json", "worker-configuration.d.ts"],
  },
  lint: {
    ignorePatterns: [".agents/**", ".claude/**", "worker-configuration.d.ts"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  test: { include: ["test/**/*.test.ts"] },
}));
