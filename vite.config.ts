import { cloudflare } from "@cloudflare/vite-plugin";
import { defineConfig } from "vite-plus";

export default defineConfig(({ mode }) => ({
  // Unit tests are pure functions; only dev and build need the Workers runtime.
  plugins: mode === "test" ? [] : [cloudflare()],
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
