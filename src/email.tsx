import { env } from "cloudflare:workers";
import type { Brand, Client } from "./db.ts";
import { brightness } from "./views/layout.tsx";

/** Cloudflare docs linked from onboarding and diagnostics. */
export const docs = {
  emailStart: "https://developers.cloudflare.com/email-service/get-started/send-emails/",
  emailDomains: "https://developers.cloudflare.com/email-service/configuration/domains/",
  emailErrors: "https://developers.cloudflare.com/email-service/api/send-emails/workers-api/#error-handling",
  emailBinding: "https://developers.cloudflare.com/email-service/api/send-emails/workers-api/",
  d1: "https://developers.cloudflare.com/d1/get-started/",
  r2: "https://developers.cloudflare.com/r2/get-started/",
  customDomains: "https://developers.cloudflare.com/workers/configuration/routing/custom-domains/",
  rateLimit: "https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/",
  imagesBinding: "https://developers.cloudflare.com/images/transform-images/bindings/",
};

export const isEmail = (text: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text);

/** Plain-language fixes for the Email Sending binding's error codes. */
const fixes: Record<string, string> = {
  NO_BINDING: 'Add "send_email": [{ "name": "EMAIL" }] to wrangler.jsonc and redeploy.',
  E_SENDER_NOT_VERIFIED:
    "The sender address's domain isn't onboarded to Cloudflare Email Sending yet. In the Cloudflare dashboard open Email Service → Email Sending → Onboard Domain, pick the domain, then allow 5–15 minutes for DNS to update.",
  E_SENDER_DOMAIN_NOT_AVAILABLE:
    "This Cloudflare account can't send from the sender's domain. The domain must use Cloudflare DNS in the same account as this Worker and be onboarded to Email Sending.",
  E_RECIPIENT_NOT_ALLOWED:
    "The send_email binding in wrangler.jsonc restricts who can receive email. Remove allowed_destination_addresses (or add this address) and redeploy.",
  E_RECIPIENT_SUPPRESSED:
    "This address bounced or reported spam before, so Cloudflare suppresses it. Remove it from the suppression list on the Email Sending page if it's correct.",
  E_ACCOUNT_SUSPENDED:
    "Email Sending is paused for this Cloudflare account. Check the Email Service page in the dashboard.",
  E_RATE_LIMIT_EXCEEDED: "Too many emails in a short time. Wait a minute and try again.",
  E_DAILY_LIMIT_EXCEEDED: "Today's sending limit is used up. Try again tomorrow.",
  E_DELIVERY_FAILED:
    "Cloudflare accepted the email but couldn't deliver it. Double-check the recipient's address.",
  E_VALIDATION_ERROR:
    "Cloudflare rejected the email. Check that the sender and recipient addresses are valid.",
  E_FIELD_MISSING: "Cloudflare rejected the email. Check that the sender and recipient addresses are valid.",
};

/** An Email Sending failure as a short message, its error code and how to fix it. */
export function emailError(error: unknown) {
  const { code, message } = error as { code?: string; message?: string };
  return {
    code,
    message: message || String(error),
    fix:
      (code && fixes[code]) ||
      (/plan|paid|entitle/i.test(message ?? "")
        ? "Email Sending needs the Workers Paid plan on this Cloudflare account."
        : undefined),
  };
}

/** A short email proving that sending works end to end. */
export async function sendTest(brand: Brand, to: string) {
  const from = brand.name || "Vignette";
  const html = (
    <html>
      <body style="margin:0;padding:32px 16px;background:#f4f2ee;font-family:Helvetica,Arial,sans-serif;color:#1a1a1a">
        <div style="max-width:480px;margin:0 auto;padding:28px 32px;background:#fff;border-radius:14px;line-height:1.6">
          <h1 style="margin:0 0 12px;font-size:20px">Email sending works</h1>
          <p style="margin:0">
            Client invitations will come from <strong>{from}</strong> &lt;{brand.sender}&gt;
            {brand.email ? <> and replies will go to {brand.email}</> : ""}.
          </p>
        </div>
      </body>
    </html>
  );
  await env.EMAIL.send({
    to,
    from: { email: brand.sender, name: from },
    replyTo: brand.email || undefined,
    subject: "Vignette test email",
    text: `Email sending works.\n\nClient invitations will come from ${from} <${brand.sender}>${brand.email ? ` and replies will go to ${brand.email}` : ""}.`,
    html: `<!doctype html>${await html}`,
  });
}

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
