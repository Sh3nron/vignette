## What changes

<!-- For whom, and why. -->

## Checklist

- [ ] `CHANGELOG.md`: a line under **Unreleased** for anything people will notice (or not needed: internal only)
- [ ] `vp check`, `vp test` and `vp run e2e` pass
- [ ] Database changes are new entries at the end of `migrations` in `src/db.ts`, never edits to old ones
- [ ] `package.json`'s version is untouched: only the Release workflow sets versions
