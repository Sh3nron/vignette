import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import type { Brand } from "../db.ts";
import base from "../styles/base.css?inline";

const serif = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
const sans = 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif';
const w = "wght@400;500;600";

/**
 * Gallery typefaces. The two built-in ones use fonts already on the visitor's device; the rest
 * are Google Fonts, which the Worker fetches once and serves from your own domain (see
 * /fonts in worker.tsx), so visitors' browsers never contact Google.
 */
export const typefaces: Record<string, { label: string; stack: string; google?: string }> = {
  serif: { label: "Editorial serif", stack: serif },
  sans: { label: "Modern sans", stack: sans },
  cormorant: {
    label: "Cormorant Garamond",
    stack: `"Cormorant Garamond", ${serif}`,
    google: `Cormorant Garamond:${w}`,
  },
  playfair: {
    label: "Playfair Display",
    stack: `"Playfair Display", ${serif}`,
    google: `Playfair Display:${w}`,
  },
  garamond: { label: "EB Garamond", stack: `"EB Garamond", ${serif}`, google: `EB Garamond:${w}` },
  lora: { label: "Lora", stack: `Lora, ${serif}`, google: `Lora:${w}` },
  fraunces: { label: "Fraunces", stack: `Fraunces, ${serif}`, google: `Fraunces:${w}` },
  bodoni: { label: "Bodoni Moda", stack: `"Bodoni Moda", ${serif}`, google: `Bodoni Moda:${w}` },
  baskerville: {
    label: "Libre Baskerville",
    stack: `"Libre Baskerville", ${serif}`,
    google: "Libre Baskerville:wght@400;700",
  },
  dmserif: { label: "DM Serif Display", stack: `"DM Serif Display", ${serif}`, google: "DM Serif Display" },
  cinzel: { label: "Cinzel (all capitals)", stack: `Cinzel, ${serif}`, google: `Cinzel:${w}` },
  marcellus: { label: "Marcellus", stack: `Marcellus, ${serif}`, google: "Marcellus" },
  inter: { label: "Inter", stack: `Inter, ${sans}`, google: `Inter:${w}` },
  manrope: { label: "Manrope", stack: `Manrope, ${sans}`, google: `Manrope:${w}` },
  dmsans: { label: "DM Sans", stack: `"DM Sans", ${sans}`, google: `DM Sans:${w}` },
  montserrat: { label: "Montserrat", stack: `Montserrat, ${sans}`, google: `Montserrat:${w}` },
  jost: { label: "Jost", stack: `Jost, ${sans}`, google: `Jost:${w}` },
  raleway: { label: "Raleway", stack: `Raleway, ${sans}`, google: `Raleway:${w}` },
  josefin: { label: "Josefin Sans", stack: `"Josefin Sans", ${sans}`, google: `Josefin Sans:${w}` },
  outfit: { label: "Outfit", stack: `Outfit, ${sans}`, google: `Outfit:${w}` },
};

const typeface = (b: Brand) => (Object.hasOwn(typefaces, b.font) ? typefaces[b.font]! : typefaces.serif!);
export const fontCss = (key: string) => `/fonts/${key}.css`;

/** Perceived brightness 0–1 of a #rrggbb colour, good enough to pick readable text. */
export const brightness = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

/**
 * Small print (dates, counts, buttons, photo details) is set in the device's sans-serif when the
 * brand's typeface is a serif, the way a magazine pairs them; a sans-serif brand uses its own.
 */
export const uiStack = (stack: string) => (stack.endsWith("sans-serif") ? stack : sans);

export const theme = (b: Brand) =>
  `:root{--bg:${b.bg};--fg:${brightness(b.bg) > 0.6 ? "#161616" : "#f2efe9"};--accent:${b.accent};` +
  `--on-accent:${brightness(b.accent) > 0.6 ? "#161616" : "#fff"};--font:${typeface(b).stack};` +
  `--ui:${uiStack(typeface(b).stack)}}`;

export type Size = "t" | "d" | "h";

/**
 * A photo's thumbnail ("t"), web-size ("d") or high-resolution ("h") rendition. It lives under
 * the album's path so the album's unlock cookie, which is scoped to /a/<id>, travels with every
 * image request. `rev` changes when the renditions are rebuilt, so cached copies are bypassed.
 */
export const imageUrl = (album: string, photo: string, size: Size, rev?: number | null) =>
  `/a/${album}/i/${photo}/${size}${rev ? `?v=${rev}` : ""}`;

/** The burned-in watermark as the browser draws it, for uploads and rebuilds. */
export const watermarkFor = (b: Brand) => ({
  size: b.wmSize,
  opacity: b.wmOpacity,
  position: b.wmPosition,
  logo: logoUrl(b),
  text: b.name || "Vignette",
});

export const logoUrl = (b: Brand) => (b.logo ? `/logo?v=${b.logo}` : "");

export const script = (name: "gallery" | "admin") =>
  import.meta.env.DEV ? `/src/client/${name}.ts` : `/${name}.js`;

export function Page(props: {
  title: string;
  brand: Brand;
  css: string;
  vars?: string;
  script?: "gallery" | "admin";
  /** The dashboard's pages apply the saved light/dark choice before they are drawn. */
  themed?: boolean;
  head?: Child;
  bodyClass?: string;
  children: Child;
}) {
  const { brand } = props;
  // Pages in the brand's theme (galleries, portals, password pages) use its typeface.
  const font = !props.vars && typeface(brand).google ? fontCss(brand.font) : undefined;
  return (
    <>
      {raw("<!doctype html>")}
      <html lang="en">
        <head>
          <meta charset="utf-8" />
          <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
          <meta name="robots" content="noindex, nofollow" />
          <meta name="theme-color" content={brand.bg} />
          <title>{props.title}</title>
          <link rel="icon" href={logoUrl(brand) || "/icon.png"} />
          {font && <link rel="stylesheet" href={font} />}
          <style dangerouslySetInnerHTML={{ __html: (props.vars ?? theme(brand)) + base + props.css }} />
          {props.themed && <script src="/theme.js" />}
          {props.head}
          {props.script && <script type="module" src={script(props.script)} />}
        </head>
        <body class={props.bodyClass}>{props.children}</body>
      </html>
    </>
  );
}

const paths = {
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 16.5v-5M12 7.6v.1",
  download: "M12 3.5v12M6.5 10.5l5.5 5.5 5.5-5.5M4.5 20.5h15",
  close: "M18 6 6 18M6 6l12 12",
  prev: "M15 18l-6-6 6-6",
  next: "M9 18l6-6-6-6",
  lock: "M6 11h12v10H6zM8.5 11V7.5a3.5 3.5 0 0 1 7 0V11",
  link: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  mail: "M3 6h18v12H3zM3.5 6.5 12 13l8.5-6.5",
  phone:
    "M5 4h3.5l1.8 4.5-2.3 1.5a11 11 0 0 0 6 6l1.5-2.3L20 15.5V19a1.5 1.5 0 0 1-1.6 1.5A16.5 16.5 0 0 1 3.5 5.6 1.5 1.5 0 0 1 5 4z",
  upload: "M12 20.5v-12M6.5 13.5 12 8l5.5 5.5M4.5 3.5h15",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  star: "M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.8z",
  plus: "M12 5v14M5 12h14",
  send: "M21 3 10 14M21 3l-6.5 18-4.5-7-7-4.5z",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z",
  back: "M19 12H5M11 18l-6-6 6-6",
  check: "M5 12.5l4.5 4.5L19 7.5",
  alert: "M12 9v4M12 16.5v.1M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
  minus: "M6 12h12",
  refresh: "M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5",
  share: "M12 15V3.5M7.5 8 12 3.5 16.5 8M5 12.5v7h14v-7",
  image: "M4 5h16v14H4zM4 15.5l4.5-4.5 4 4 2.5-2.5 5 5M15 9.4v.1",
  users: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0",
  sun: "M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2.5v2M12 19.5v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2.5 12h2M19.5 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4",
  moon: "M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z",
  monitor: "M3 5h18v11H3zM8 20h8M12 16v4",
};

export const Icon = ({ name }: { name: keyof typeof paths }) => (
  <svg class="i" viewBox="0 0 24 24" aria-hidden="true">
    <path d={paths[name]} />
  </svg>
);

/** The photographer's logo, or their name set in type when there is no logo. */
export const Brandmark = ({ brand }: { brand: Brand }) =>
  brand.logo ? (
    <img class="brandmark" src={logoUrl(brand)} alt={brand.name || "Logo"} />
  ) : (
    <span class="brandmark">{brand.name || "Vignette"}</span>
  );
