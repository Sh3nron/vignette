/**
 * A blank install, start to finish: the photographer sets up, uploads and shares; a client opens
 * the album, the portal and the photos. Every stable release passes this first (RELEASING.md).
 *
 * It leaves its data in place: the next release's upgrade test starts from it.
 */
import { type Browser, expect, type Page, test } from "@playwright/test";
import { admin, album, client, photos, studio } from "./data.ts";

test.skip(process.env.E2E_MODE === "upgrade", "Runs on a blank install");

/** Fails the test on any script error or failed request the page makes. */
function watch(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (e) => problems.push(`script error: ${e.message}`));
  page.on("response", (r) => {
    // 401 is the password page doing its job.
    if (r.status() >= 400 && r.status() !== 401) problems.push(`${r.status()} ${r.url()}`);
  });
  return () => expect(problems).toEqual([]);
}

const flash = (page: Page) => page.locator(".flash");

test("a photographer sets up, uploads and shares; their client views and downloads", async ({
  page,
  browser,
}) => {
  const clean = watch(page);
  let albumUrl = "";
  let clientUrl = "";

  await test.step("the first visit to /admin sets up the admin password", async () => {
    await page.goto("/admin");
    await expect(page).toHaveURL(/\/admin\/setup$/);
    await page.getByLabel("Password", { exact: true }).fill(admin.password);
    await page.getByLabel("Confirm password").fill(admin.password);
    await page.getByRole("button", { name: "Create admin account" }).click();
    await expect(page).toHaveURL(/\/admin\/welcome$/);
    await page.getByRole("link", { name: /Skip for now/ }).click();
    await expect(page.getByRole("heading", { name: "Albums" })).toBeVisible();
  });

  await test.step("signing out and back in works, and a wrong password doesn't", async () => {
    await page.getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/admin\/login$/);
    await page.getByLabel("Password").fill("not-the-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByText("Incorrect password.")).toBeVisible();
    await page.getByLabel("Password").fill(admin.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByRole("heading", { name: "Albums" })).toBeVisible();
  });

  await test.step("the studio name is saved", async () => {
    await page.goto("/admin/settings");
    await page.getByLabel("Business name").fill(studio);
    await page.getByRole("button", { name: "Save settings" }).click();
    await expect(flash(page)).toHaveText("Settings saved.");
    await expect(page.getByLabel("Business name")).toHaveValue(studio);
  });

  await test.step("the dashboard is dark unless chosen otherwise, and remembers the choice", async () => {
    const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const dark = "rgb(14, 14, 16)";
    const light = "rgb(230, 230, 230)";
    // The device asks for light, but nothing was chosen here: dark.
    await page.emulateMedia({ colorScheme: "light" });
    await page.goto("/admin");
    expect(await background()).toBe(dark);
    await page.getByRole("button", { name: "Light", exact: true }).click();
    await expect.poll(background).toBe(light);
    // The choice is applied before the next page is drawn.
    await page.reload();
    expect(await background()).toBe(light);
    // "Match system" follows the device.
    await page.emulateMedia({ colorScheme: "dark" });
    await page.getByRole("button", { name: "Match system" }).click();
    await expect.poll(background).toBe(dark);
    await page.emulateMedia({ colorScheme: "light" });
    await expect.poll(background).toBe(light);
    await page.getByRole("button", { name: "Dark", exact: true }).click();
    await expect.poll(background).toBe(dark);
    await page.emulateMedia({ colorScheme: null });
  });

  await test.step("the cover photo height is a setting that is remembered", async () => {
    await page.goto("/admin/settings");
    const height = page.getByLabel("Cover photo height");
    await expect(height).toHaveValue("half");
    // Ends on the slim cover, which the gallery below is checked against.
    for (const value of ["full", "slim"]) {
      await height.selectOption(value);
      await page.getByRole("button", { name: "Save settings" }).click();
      await expect(flash(page)).toHaveText("Settings saved.");
      await expect(page.getByLabel("Cover photo height")).toHaveValue(value);
    }
  });

  await test.step("an album is created and photos upload", async () => {
    await page.goto("/admin");
    await page.getByLabel("New album title").fill(album.title);
    await page.getByRole("button", { name: "Create", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: album.title })).toBeVisible();
    albumUrl = new URL(page.url()).pathname.replace("/admin/albums/", "/a/");

    // The browser makes the renditions, uploads, then reloads the page.
    await page.locator(".dropzone input[type=file]").setInputFiles(photos);
    await expect(page.locator(".thumb")).toHaveCount(photos.length, { timeout: 90_000 });
    // The first photo becomes the cover until another is chosen.
    await expect(page.locator(".thumb .badge", { hasText: "Cover" })).toHaveCount(1);
  });

  await test.step("the album gets a password and full-resolution downloads", async () => {
    await page.locator("#album-password").fill(album.password);
    await page.getByLabel("Downloads").selectOption({ label: "Full-res downloads" });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(flash(page)).toBeVisible();
    await expect(page.locator("#album-password")).toHaveValue(album.password);
  });

  await test.step("Share opens a dialog with the album's link, and Esc closes it", async () => {
    const dialog = page.getByRole("dialog", { name: `Share “${album.title}”` });
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Share", exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByLabel("Link")).toHaveValue(new RegExp(`${albumUrl}$`));
    await expect(dialog.getByRole("button", { name: "Copy link with password" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
  });

  await test.step("a client gets a portal password and the album", async () => {
    await page.goto("/admin/clients");
    await page.getByLabel("New client name").fill(client.name);
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: client.name })).toBeVisible();
    clientUrl = new URL(page.url()).pathname.replace("/admin/clients/", "/c/");
    await page.locator("#client-password").fill(client.password);
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator("#client-password")).toHaveValue(client.password);

    await page.goto(albumUrl.replace("/a/", "/admin/albums/"));
    await page.locator("select[name=client_id]").selectOption({ label: client.name });
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(page.locator("select[name=client_id]")).toHaveValue(/.+/);
  });

  await test.step("diagnostics pass for the database, storage and photo files", async () => {
    await page.goto("/admin/settings/diagnostics");
    for (const name of ["Database (D1)", "Photo storage (R2)", "Photo files", "Photo renditions"])
      await expect(page.locator("li.ok", { hasText: name })).toBeVisible();
    await expect(page.locator("#updates")).toContainText("Running Vignette");
  });

  await test.step("a wrong current password doesn't change the admin password", async () => {
    await page.goto("/admin/settings");
    await page.locator("#password summary").click();
    await page.getByLabel("Current password").fill("not-the-password");
    await page.getByLabel("New password").fill("another-password");
    await page.getByRole("button", { name: "Change password" }).click();
    await expect(page.locator("#password .flash.error")).toHaveText("Your current password is incorrect.");
  });

  await visitAlbum(browser, albumUrl);
  await visitPortal(browser, clientUrl);
  clean();
});

async function visitAlbum(browser: Browser, url: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const clean = watch(page);

  await test.step("the album asks visitors for its password", async () => {
    await page.goto(url);
    await expect(page.getByRole("heading", { name: album.title })).toBeVisible();
    await page.getByLabel("Password").fill("wrong");
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByText("That password isn't right.")).toBeVisible();
    await page.getByLabel("Password").fill(album.password);
    await page.getByRole("button", { name: "Continue" }).click();
  });

  await test.step("the gallery shows every photo", async () => {
    await expect(page.getByRole("heading", { level: 1, name: album.title })).toBeVisible();
    await expect(page.locator(".brandmark").first()).toHaveText(studio, { ignoreCase: true });
    // The slim cover is far shorter than the full one, which fills most of the screen.
    const hero = await page.locator(".hero.hero-slim").boundingBox();
    expect(hero?.height).toBeGreaterThan(150);
    expect(hero?.height).toBeLessThan(280);
    const tiles = page.locator(".tile img");
    await expect(tiles).toHaveCount(photos.length);
    for (const img of await tiles.all()) {
      await img.scrollIntoViewIfNeeded();
      await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
    }
  });

  await test.step("the viewer opens, steps through photos and closes", async () => {
    // Watch every frame of the opening: once the photo has flown in, the viewer must stay put.
    // (It once faded in a second time after landing, flashing the grid.)
    const frames = page.evaluate(async () => {
      const seen: number[] = [];
      const start = performance.now();
      while (performance.now() - start < 1500) {
        await new Promise(requestAnimationFrame);
        const viewer = document.getElementById("viewer")!;
        if (!viewer.hidden) seen.push(Number(getComputedStyle(viewer).opacity));
      }
      return seen;
    });
    await page.locator(".tile").first().click();
    const opacities = await frames;
    expect(opacities.length).toBeGreaterThan(10);
    expect(Math.min(...opacities), "the viewer's opacity while opening").toBe(1);
    const viewer = page.locator("#viewer");
    await expect(viewer).toBeVisible();
    await expect(page.locator("#counter")).toHaveText(`1 / ${photos.length}`);
    await expect
      .poll(() => page.locator("#photo").evaluate((el: HTMLImageElement) => el.naturalWidth))
      .toBeGreaterThan(0);
    await page.keyboard.press("ArrowRight");
    await expect(page.locator("#counter")).toHaveText(`2 / ${photos.length}`);
    await page.keyboard.press("i");
    await expect(page.locator("#info-name")).not.toBeEmpty();
    await page.keyboard.press("Escape");
    await expect(viewer).toBeHidden();
  });

  await test.step("a photo and the whole album download", async () => {
    const photo = await page.locator(".tile").first().getAttribute("href");
    const one = await page.request.get(`${url}/p/${photo!.slice(1)}`);
    expect(one.status()).toBe(200);
    expect(one.headers()["content-type"]).toMatch(/^image\//);
    expect((await one.body()).length).toBeGreaterThan(1000);

    const zip = await page.request.get(`${url}/download`);
    expect(zip.status()).toBe(200);
    expect((await zip.body()).subarray(0, 2).toString()).toBe("PK");
  });

  clean();
  await context.close();
}

async function visitPortal(browser: Browser, url: string) {
  const context = await browser.newContext();
  const page = await context.newPage();
  const clean = watch(page);

  await test.step("the client portal opens with its password and lists the album", async () => {
    await page.goto(url);
    await page.getByLabel("Password").fill(client.password);
    await page.getByRole("button", { name: "Continue" }).click();
    await expect(page.getByRole("heading", { level: 1, name: client.name })).toBeVisible();
    await page.getByRole("link", { name: new RegExp(album.title) }).click();
  });

  await test.step("the portal password opens its albums too", async () => {
    await expect(page.getByRole("heading", { level: 1, name: album.title })).toBeVisible();
    await expect(page.locator(".tile")).toHaveCount(photos.length);
  });

  clean();
  await context.close();
}
