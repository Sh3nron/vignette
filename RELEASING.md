# Releasing Vignette

Photographers run Vignette for their clients, so an update must never break a working install. Releases are deliberate, tested twice, and the update check only ever offers stable ones.

## Channels

| What                  | Where                                  | Version      | Who runs it                                                                                            |
| --------------------- | -------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------ |
| **Stable**            | tags `v1.2.0`, the `stable` branch     | `1.2.0`      | Everyone. The Deploy button, the README's install commands and the in-app update check all point here. |
| **Release candidate** | tags `v1.2.0-rc.1`, GitHub prereleases | `1.2.0-rc.1` | You, on a test instance, before promoting it. Never offered as an update.                              |
| **Development**       | the `main` branch                      | `1.2.1-dev`  | Contributors. Unreleased, and labelled "Development build" in the admin.                               |

The running version is in the admin footer and under **Settings → Diagnostics → Updates**. It comes from `package.json` at build time, so `main` always says `-dev`: only the Release workflow writes real version numbers, and CI fails if `main` says anything else.

## Making a release

1. **Check the changelog.** Everything under `## Unreleased` in `CHANGELOG.md` becomes the release notes. Write it for photographers.
2. **Release a candidate.** Actions → **Release** → Run workflow, version `1.2.0-rc.1`. It runs the full gate (below), tags the candidate and publishes it as a GitHub prerelease. `main` and `stable` don't move.
3. **Try it for real.** Update a real (test) instance to the candidate, with data in it: `git pull https://github.com/Sh3nron/vignette v1.2.0-rc.1`, then `vp run deploy`. Upload, share, open the gallery on a phone, and run **Settings → Diagnostics**. Give it at least a day if the release changes storage, the database or uploads.
4. **Fix and repeat if needed.** Fixes land on `main` as usual; release `1.2.0-rc.2` and try that.
5. **Promote it.** Run **Release** again with version `1.2.0`. It refuses unless the newest candidate has exactly the same code as `main` (only `package.json` and `CHANGELOG.md` may differ), so stable is always something you tried. It runs the gate again, commits the version and the dated changelog to `main`, tags `v1.2.0`, moves `stable` to it, publishes the release as **Latest**, and moves `main` on to `1.2.1-dev`.

## The gate

Every candidate and every stable release runs all of this on exactly the code it ships, before anything is pushed:

- `vp check`: formatting, lint and types
- `vp test`: unit tests
- `vp build`: the production build
- `vp run e2e` (`e2e/install.spec.ts`): the production build in the local Workers runtime, from a blank install: setup, sign-in, settings, album creation, real uploads processed in the browser, passwords, a client and their portal, Diagnostics, the gallery, the viewer and both kinds of download. It fails on any script error or failed request.
- `scripts/upgrade-test.sh` (`e2e/upgrade.spec.ts`): the previous stable release sets up an install and fills it, then this build starts on that data. Sign-in, every album, photo and password must survive, and Diagnostics must pass after the database migrations run.

CI runs everything but the upgrade test on every pull request and push to `main`.

## Version numbers

- **Patch** (`1.2.1`): fixes only.
- **Minor** (`1.3.0`): new features. Updates stay automatic: no manual steps, ever.
- **Major** (`2.0.0`): only if an update ever needs the photographer to do something by hand. Say exactly what in the release notes.

## If something goes wrong

- **Bad candidate:** release the next `-rc.N`. Candidates are never offered to anyone.
- **Bad stable release:** fix forward with a patch release (candidate first, as always). Never move or delete a published tag, and never move `stable` backwards: installs may already have run its database migrations, and older code can't read newer data.
- **The workflow failed at Publish because `main` moved:** run it again.
