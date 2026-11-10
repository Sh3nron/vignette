/**
 * What the install test creates. The upgrade test signs in to data made by the PREVIOUS
 * release's install test, so never change the admin password: older releases seeded with it.
 */
export const admin = { password: "e2e-admin-password" };

export const album = { title: "Coastline", password: "tidepool-42" };
export const client = { name: "Rivera Family", password: "harbour-7" };
export const studio = "E2E Studio";

export const photos = ["dawn.jpg", "ridge.jpg", "dusk.jpg"].map(
  (name) => new URL(`fixtures/${name}`, import.meta.url).pathname,
);
