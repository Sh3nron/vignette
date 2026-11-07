import { env } from "cloudflare:workers";
import type { Brand, Client } from "./db.ts";
import { brightness } from "./views/layout.tsx";

/**
 * Sends a branded invitation to a client: a cover photo, a short message and one button.
 * Used both for a single album ("your gallery is ready") and for a client's portal.
 */
export async function sendInvite(opts: {
  client: Client;
  brand: Brand;
  subject: string;
  title: string;
  message: string;
  link: string;
  button: string;
  password?: string | null;
  cover?: string; // absolute image URL
  portal?: string; // absolute link to all of the client's galleries
}) {
  const { client, brand, link, password, portal } = opts;
  const from = brand.name || "Your photographer";
  const greeting = `Hi ${client.name},`;
  const contact = [brand.website, brand.phone].filter(Boolean);
  const origin = new URL(link).origin;

  const text = [
    greeting,
    "",
    opts.message,
    "",
    `${opts.button}: ${link}`,
    password ? `Password: ${password}` : "",
    portal ? `All your galleries: ${portal}` : "",
    "",
    from,
    ...contact,
  ]
    .filter((line, i, all) => line || all[i - 1])
    .join("\n");

  const html = (
    <html>
      <body style="margin:0;padding:32px 16px;background:#f4f2ee;font-family:Georgia,'Times New Roman',serif;color:#1a1a1a">
        <table
          role="presentation"
          width="100%"
          cellpadding="0"
          cellspacing="0"
          style="max-width:560px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden"
        >
          <tr>
            <td
              style={`padding:28px 36px;text-align:center;background:${brand.bg};color:${brightness(brand.bg) > 0.6 ? "#161616" : "#f2efe9"}`}
            >
              {brand.logo ? (
                <img
                  src={`${origin}/logo?v=${brand.logo}`}
                  alt={from}
                  style="max-height:44px;max-width:200px"
                />
              ) : (
                <span style="font-size:15px;letter-spacing:3px;text-transform:uppercase">{from}</span>
              )}
            </td>
          </tr>
          {opts.cover && (
            <tr>
              <td>
                <a href={link}>
                  <img src={opts.cover} alt="" width="560" style="display:block;width:100%;height:auto" />
                </a>
              </td>
            </tr>
          )}
          <tr>
            <td style="padding:32px 36px 36px;font-size:16px;line-height:1.6">
              <h1 style="margin:0 0 18px;font-size:26px;font-weight:normal;line-height:1.2">{opts.title}</h1>
              <p style="margin:0 0 12px">{greeting}</p>
              <p style="margin:0 0 26px">{opts.message}</p>
              <a
                href={link}
                style={`display:inline-block;padding:13px 26px;border-radius:999px;background:${brand.accent};color:${brightness(brand.accent) > 0.6 ? "#161616" : "#fff"};text-decoration:none;font-family:Helvetica,Arial,sans-serif;font-size:14px;font-weight:bold`}
              >
                {opts.button}
              </a>
              {password && (
                <p style="margin:22px 0 0;font-size:14px;color:#555">
                  Password:{" "}
                  <strong style="font-family:Menlo,Consolas,monospace;color:#1a1a1a">{password}</strong>
                </p>
              )}
              {portal && (
                <p style="margin:14px 0 0;font-size:14px">
                  <a href={portal} style="color:#555">
                    See all your galleries
                  </a>
                </p>
              )}
            </td>
          </tr>
          <tr>
            <td style="padding:20px 36px;border-top:1px solid #eee;font-size:13px;color:#777;text-align:center">
              {[from, ...contact].join("  ·  ")}
            </td>
          </tr>
        </table>
      </body>
    </html>
  );

  await env.EMAIL.send({
    to: { email: client.email, name: client.name },
    from: { email: brand.sender, name: from },
    replyTo: brand.email || undefined,
    subject: opts.subject,
    text,
    html: `<!doctype html>${await html}`,
  });
}
