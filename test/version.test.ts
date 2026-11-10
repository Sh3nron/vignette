import { expect, test } from "vite-plus/test";
import { newer } from "../src/version.ts";

test("compares each part as a number", () => {
  expect(newer("1.10.0", "1.9.2")).toBe(true);
  expect(newer("2.0.0", "1.99.99")).toBe(true);
  expect(newer("1.0.1", "1.0.0")).toBe(true);
});

test("is false for the same or an older version", () => {
  expect(newer("1.0.0", "1.0.0")).toBe(false);
  expect(newer("1.0.0", "1.0.1")).toBe(false);
  expect(newer("0.9.0", "1.0.0")).toBe(false);
});

test("treats missing parts as zero", () => {
  expect(newer("1.1", "1.0.9")).toBe(true);
  expect(newer("1.0", "1.0.0")).toBe(false);
});
