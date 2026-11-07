const enc = new TextEncoder();
const b64 = (bytes: ArrayBuffer | Uint8Array) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export const randomSecret = () => b64(crypto.getRandomValues(new Uint8Array(32)));

/** Readable random IDs for share links: no 0/o/1/l/i look-alikes. */
export function randomId(length = 10) {
  const alphabet = "23456789abcdefghjkmnpqrstuvwxyz";
  return Array.from(crypto.getRandomValues(new Uint8Array(length)), (n) => alphabet[n % 31]).join("");
}

/** PBKDF2-SHA256 at 100k iterations, the Workers maximum. Stored as "salt:hash". */
export async function hashPassword(password: string, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt, iterations: 100_000 },
    key,
    256,
  );
  return `${b64(salt)}:${b64(bits)}`;
}

export async function checkPassword(password: string, stored: string) {
  const fresh = await hashPassword(password, unb64(stored.split(":")[0]!));
  let diff = fresh.length ^ stored.length;
  for (let i = 0; i < fresh.length; i++) diff |= fresh.charCodeAt(i) ^ stored.charCodeAt(i);
  return diff === 0;
}

const hmac = (secret: string) =>
  crypto.subtle.importKey("raw", unb64(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

export const sign = async (secret: string, message: string) =>
  b64(await crypto.subtle.sign("HMAC", await hmac(secret), enc.encode(message)));

export async function verify(secret: string, message: string, signature = "") {
  try {
    return await crypto.subtle.verify("HMAC", await hmac(secret), unb64(signature), enc.encode(message));
  } catch {
    return false;
  }
}

/** Stateless admin session: "<expiry>.<signature>". Rotating the secret logs everyone out. */
export async function createSession(secret: string, days = 30) {
  const expires = Date.now() + days * 864e5;
  return `${expires}.${await sign(secret, `admin.${expires}`)}`;
}

export async function checkSession(secret: string, token = "") {
  const [expires = "", signature] = token.split(".", 2);
  return Number(expires) > Date.now() && (await verify(secret, `admin.${expires}`, signature));
}

/**
 * Unlock tokens for an album ("a") or a client portal ("c"). They sign the password, so
 * changing it revokes every visitor's access.
 */
export const accessKey = (kind: "a" | "c", id: string, password: string) => `${kind}.${id}.${password}`;
