/**
 * The update path. scripts/upgrade-test.sh runs the previous stable release's install test,
 * then starts THIS build on the data it left behind. Everything made before the update must
 * still be there and still work: sign-in, albums, photos, passwords and downloads.
 *
 * It reads what exists rather than assuming names, so it works against any older release.
 */
import { expect, test } from "@playwright/test";
import { admin } from "./data.ts";

test.skip(process.env.E2E_MODE !== "upgrade", "Runs on data from the previous release");

test("everything made by the previous release survives the update", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await test.step("the admin signs in with the password set before the update", async () => {
    await page.goto("/admin/login");
    await page.getByLabel("Password").fill(admin.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Albums" })).toBeVisible();
  });

  const albums = await page
    .locator(".cards a.album")
    .evaluateAll((links) => links.map((a) => (a as HTMLAnchorElement).pathname));
  expect(albums.length, "the previous release's albums").toBeGreaterThan(0);

  for (const path of albums) {
    await test.step(`album ${path} keeps its photos, and visitors still get in`, async () => {
      await page.goto(path);
      const count = await page.locator(".thumb").count();
      expect(count).toBeGreaterThan(0);
      const password = await page.locator("#album-password").inputValue();

      const context = await browser.newContext();
      const visitor = await context.newPage();
      visitor.on("pageerror", (e) => errors.push(e.message));
      const gallery = path.replace("/admin/albums/", "/a/");
      await visitor.goto(gallery);
      if (password) {
        await visitor.getByLabel("Password").fill(password);
        await visitor.getByRole("button", { name: "Continue" }).click();
      }
      const tiles = visitor.locator(".tile img");
      await expect(tiles).toHaveCount(count);
      for (const img of await tiles.all()) {
        await img.scrollIntoViewIfNeeded();
        await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
      }
      await visitor.locator(".tile").first().click();
      await expect
        .poll(() => visitor.locator("#photo").evaluate((el: HTMLImageElement) => el.naturalWidth))
        .toBeGreaterThan(0);
      await context.close();
    });
  }

  await test.step("diagnostics pass after the migrations run", async () => {
    await page.goto("/admin/settings/diagnostics");
    for (const name of ["Database (D1)", "Photo storage (R2)", "Photo files"])
      await expect(page.locator("li.ok", { hasText: name })).toBeVisible();
  });

  expect(errors).toEqual([]);
});
