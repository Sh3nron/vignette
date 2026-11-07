import { expect, test } from "vite-plus/test";
import {
  checkPassword,
  checkSession,
  createSession,
  hashPassword,
  randomId,
  randomSecret,
  sign,
  verify,
} from "../src/auth.ts";

test("passwords hash with a salt and verify", async () => {
  const stored = await hashPassword("correct horse battery");
  expect(stored).not.toBe(await hashPassword("correct horse battery"));
  expect(await checkPassword("correct horse battery", stored)).toBe(true);
  expect(await checkPassword("wrong", stored)).toBe(false);
});

test("signatures reject tampering and other secrets", async () => {
  const secret = randomSecret();
  const signature = await sign(secret, "album.abc.hunter2");
  expect(await verify(secret, "album.abc.hunter2", signature)).toBe(true);
  expect(await verify(secret, "album.abc.hunter3", signature)).toBe(false);
  expect(await verify(randomSecret(), "album.abc.hunter2", signature)).toBe(false);
  expect(await verify(secret, "album.abc.hunter2", "not base64!")).toBe(false);
});

test("sessions expire and are bound to the secret", async () => {
  const secret = randomSecret();
  expect(await checkSession(secret, await createSession(secret))).toBe(true);
  expect(await checkSession(secret, await createSession(secret, -1))).toBe(false);
  expect(await checkSession(randomSecret(), await createSession(secret))).toBe(false);
  expect(await checkSession(secret, undefined)).toBe(false);
});

test("share ids avoid look-alike characters", () => {
  expect(randomId()).toMatch(/^[2-9a-hjkmnp-z]{10}$/);
});
