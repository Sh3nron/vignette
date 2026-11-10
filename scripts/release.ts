/**
 * Release tooling. The Release workflow runs it; see RELEASING.md for the process.
 *
 *   node scripts/release.ts prepare 1.2.0-rc.1 [--notes file]   a release candidate
 *   node scripts/release.ts prepare 1.2.0 [--notes file]        promote that candidate to stable
 *   node scripts/release.ts next-dev 1.2.0                      main's version after releasing 1.2.0
 *   node scripts/release.ts check                               CI: main's version and changelog are in order
 *
 * `prepare` refuses anything unsafe: a version that isn't newer than every release so far, a
 * stable release without a candidate of exactly the same code, or an empty changelog.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { compare, isDev, isStable, nextDev, parse } from "../src/semver.ts";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const fail = (message: string): never => {
  console.error(`✗ ${message}`);
  process.exit(1);
};
const output = (key: string, value: string) => {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`);
  console.log(`${key}=${value}`);
};

const pkgPath = "package.json";
const changelogPath = "CHANGELOG.md";
const pkgVersion = () => (JSON.parse(readFileSync(pkgPath, "utf8")) as { version: string }).version;
const setPkgVersion = (v: string) =>
  writeFileSync(pkgPath, readFileSync(pkgPath, "utf8").replace(/"version": "[^"]*"/, `"version": "${v}"`));

/** Every release tag so far, oldest first. */
const releaseTags = () =>
  git("tag", "--list", "v*")
    .split("\n")
    .filter((t) => parse(t) && !isDev(t))
    .sort(compare);

/** The text under "## Unreleased", up to the next version heading. */
function unreleased(changelog: string) {
  const match = /^## Unreleased[ \t]*\n([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(changelog);
  if (!match) fail(`${changelogPath} has no "## Unreleased" section.`);
  return match![1]!.trim();
}

const today = () => new Date().toISOString().slice(0, 10);

function prepare(version: string, notesPath?: string) {
  const v = parse(version) ?? fail(`"${version}" isn't a version like 1.2.0 or 1.2.0-rc.1.`);
  const stable = isStable(version);
  if (!stable && !(v.pre[0] === "rc" && typeof v.pre[1] === "number" && v.pre.length === 2))
    fail(`Release candidates are named like ${v.major}.${v.minor}.${v.patch}-rc.1.`);
  const tag = `v${version}`;
  const tags = releaseTags();
  if (tags.includes(tag)) fail(`${tag} already exists.`);
  const newest = tags.at(-1);
  if (newest && compare(version, newest) <= 0) fail(`${version} isn't newer than ${newest}.`);
  if (git("status", "--porcelain", "--untracked-files=no")) fail("The working tree has uncommitted changes.");

  const changelog = readFileSync(changelogPath, "utf8");
  const changes = unreleased(changelog);
  if (!changes) fail(`Nothing under "## Unreleased" in ${changelogPath}: say what this release changes.`);

  if (stable) {
    // Stable means "exactly what a candidate already shipped": same code, new version number.
    const candidates = tags.filter((t) => t.startsWith(`${tag}-rc.`));
    const candidate =
      candidates.at(-1) ?? fail(`Release ${version}-rc.1 first, try it on a real instance, then promote it.`);
    const changed = git(
      "diff",
      "--name-only",
      candidate,
      "HEAD",
      "--",
      ".",
      ":!package.json",
      ":!CHANGELOG.md",
    );
    if (changed)
      fail(
        `main has changed since ${candidate}:\n${changed}\nRelease a new candidate (${version}-rc.${Number(parse(candidate)!.pre[1]) + 1}) and test that instead.`,
      );
    console.log(`✓ Same code as ${candidate}`);
    writeFileSync(
      changelogPath,
      changelog.replace(/^## Unreleased[ \t]*\n+/m, `## Unreleased\n\n## [${version}] - ${today()}\n\n`),
    );
  }
  setPkgVersion(version);

  const notes = stable
    ? changes
    : `**Release candidate.** For trying on a test instance before ${v.major}.${v.minor}.${v.patch} is released; installs never update to it on their own.\n\n${changes}`;
  if (notesPath) writeFileSync(notesPath, `${notes}\n`);
  const previous = tags.filter((t) => isStable(t)).at(-1) ?? "";
  output("tag", tag);
  output("prerelease", String(!stable));
  output("previous", previous);
  console.log(
    `✓ Prepared ${tag}${previous ? `; the update test starts from ${previous}` : "; no earlier stable release to test updating from"}`,
  );
}

/** main's version and changelog, checked on every push and pull request. */
function check() {
  const version = pkgVersion();
  const tags = releaseTags();
  const atTag =
    tags.includes(`v${version}`) && git("rev-list", "-n1", `v${version}`) === git("rev-parse", "HEAD");
  if (!atTag) {
    if (!isDev(version))
      fail(
        `package.json says ${version}, but main must say X.Y.Z-dev between releases: the Release workflow sets real versions.`,
      );
    const stable = tags.filter((t) => isStable(t)).at(-1);
    if (stable && compare(version, stable) <= 0)
      fail(`${version} isn't newer than the last release, ${stable}.`);
  }
  unreleased(readFileSync(changelogPath, "utf8"));
  console.log(`✓ ${version}: version and changelog are in order`);
}

const [command, arg, ...rest] = process.argv.slice(2);
const notesFlag = rest.indexOf("--notes");
if (command === "prepare" && arg) prepare(arg, notesFlag >= 0 ? rest[notesFlag + 1] : undefined);
else if (command === "next-dev" && arg) {
  setPkgVersion(nextDev(arg));
  output("next", nextDev(arg));
} else if (command === "check") check();
else fail("Usage: node scripts/release.ts prepare <version> [--notes file] | next-dev <version> | check");
