import { raw } from "hono/html";
import type { Child } from "hono/jsx";
import type { Brand } from "../db.ts";
import base from "../styles/base.css?inline";

const fonts = {
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", sans-serif',
  serif: '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif',
};

/** Perceived brightness 0–1 of a #rrggbb colour, good enough to pick readable text. */
export const brightness = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
};

export const theme = (b: Brand) =>
  `:root{--bg:${b.bg};--fg:${brightness(b.bg) > 0.6 ? "#161616" : "#f2efe9"};--accent:${b.accent};` +
  `--on-accent:${brightness(b.accent) > 0.6 ? "#161616" : "#fff"};--font:${fonts[b.font]}}`;

export const logoUrl = (b: Brand) => (b.logo ? `/logo?v=${b.logo}` : "");

export const script = (name: "gallery" | "admin") =>
  import.meta.env.DEV ? `/src/client/${name}.ts` : `/${name}.js`;

export function Page(props: {
  title: string;
  brand: Brand;
  css: string;
  vars?: string;
  script?: "gallery" | "admin";
  head?: Child;
  bodyClass?: string;
  children: Child;
}) {
  const { brand } = props;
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
          <link rel="icon" href={logoUrl(brand) || "/favicon.svg"} />
          <style dangerouslySetInnerHTML={{ __html: (props.vars ?? theme(brand)) + base + props.css }} />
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
