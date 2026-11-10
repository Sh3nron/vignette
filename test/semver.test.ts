import { expect, test } from "vite-plus/test";
import { compare, isDev, isStable, newer, nextDev, parse } from "../src/semver.ts";

test("compares each part as a number", () => {
  expect(newer("1.10.0", "1.9.2")).toBe(true);
  expect(newer("2.0.0", "1.99.99")).toBe(true);
  expect(newer("1.0.0", "1.0.0")).toBe(false);
  expect(newer("v1.0.1", "1.0.0")).toBe(true);
});

test("ranks dev builds and release candidates below their release", () => {
  const order = [
    "1.0.0-dev",
    "1.0.0-rc.1",
    "1.0.0-rc.2",
    "1.0.0-rc.10",
    "1.0.0",
    "1.0.1-dev",
    "1.1.0-rc.1",
    "1.1.0",
  ];
  for (let i = 1; i < order.length; i++) expect(compare(order[i - 1]!, order[i]!)).toBeLessThan(0);
});

test("a development build is never offered a candidate or an older release", () => {
  expect(newer("1.0.0", "1.0.1-dev")).toBe(false);
  expect(newer("1.0.1", "1.0.1-dev")).toBe(true);
});

test("tells the channels apart", () => {
  expect(isStable("1.2.0")).toBe(true);
  expect(isStable("1.2.0-rc.1")).toBe(false);
  expect(isDev("1.2.0-dev")).toBe(true);
  expect(isDev("1.2.0-rc.1")).toBe(false);
  expect(parse("1.2")).toBeUndefined();
});

test("main moves to the next patch after a release", () => {
  expect(nextDev("1.2.0")).toBe("1.2.1-dev");
});
