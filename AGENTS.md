# Working on Vignette

Private client photo galleries on Cloudflare Workers: Hono JSX, D1, R2, built with Vite+ (`vp`). Photographers run their own copy and update it from our releases, so **stability matters more than speed**. Read `RELEASING.md` before anything touching versions, releases or the update check.

## Commands

```sh
vp install        # dependencies
vp dev            # local Workers runtime with local D1/R2 (http://localhost:5173, set up at /admin)
vp check          # format, lint and types: must pass
vp test           # unit tests (test/)
vp run e2e        # end-to-end against the production build on a blank install (e2e/)
```

`vp run e2e` needs Chromium: `vp exec playwright install chromium`, or point `CHROMIUM_PATH` at one you have.

## Rules

- **Work on a branch and open a pull request into `main`.** Never push to `main` or `stable` directly, and never create, move or delete tags.
- **Never change `version` in `package.json`.** `main` always says `X.Y.Z-dev`; only the Release workflow sets real versions, and CI fails otherwise.
- **Never release.** Releases are run by the maintainer from the Actions tab (`RELEASING.md`). Don't run `scripts/release.ts prepare` or the Release workflow unless the maintainer explicitly asks for that specific release.
- **Update `CHANGELOG.md`** under `## Unreleased` for anything a photographer or their clients would notice. One line each, in plain language. Skip internal-only changes.
- **Database changes are migrations:** append to `migrations` in `src/db.ts`; never edit or reorder existing entries, and never make a change that older data can't survive. Installs update in place and can't roll back.
- **Changing how photos are stored?** Bump `renditions.version` in `src/renditions.ts` so older photos are offered a rebuild.
- **Keep the end-to-end tests passing, and extend them** when you add a flow people depend on. Never change the admin password in `e2e/data.ts`: the upgrade test signs in to data made by older releases with it.
- **Tell users to update to release tags, never to `main`.** Instructions, docs and the update check point at `stable` or a `vX.Y.Z` tag.
- `wrangler.local.jsonc` holds an instance's own settings and is gitignored; never commit it or put account details anywhere else.
