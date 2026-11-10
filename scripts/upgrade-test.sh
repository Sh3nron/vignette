#!/usr/bin/env bash
# The update path, tested for real: the previous stable release sets up an install and fills it
# with albums, photos and a client (its own end-to-end test), then this build starts on that
# data and e2e/upgrade.spec.ts checks it all survived.
#
#   scripts/upgrade-test.sh v1.0.0
set -euo pipefail

previous=${1:?usage: scripts/upgrade-test.sh <previous release tag>}
scratch=$(mktemp -d)
state="$scratch/state"
old="$scratch/previous"
mkdir -p "$state"

git worktree add --detach "$old" "$previous"
trap 'git worktree remove --force "$old"; rm -rf "$scratch"' EXIT

echo "▸ $previous: blank install, filled by its end-to-end test"
(cd "$old" && vp install --frozen-lockfile && vp exec playwright install chromium && VIGNETTE_STATE="$state" vp run e2e)

echo "▸ This build, started on $previous's data"
VIGNETTE_STATE="$state" E2E_MODE=upgrade vp run e2e
