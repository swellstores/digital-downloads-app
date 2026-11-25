import { isUniqueViolation } from "./errors";
import { randomToken, safeEqual } from "./tokens";
import type { Page } from "./types";

/**
 * Ed25519 signatures on license API answers. The answer is serialized once and
 * signed as bytes, then sent as {data: base64, sig: base64, kid}, so clients
 * verify the exact bytes and never have to canonicalize JSON. Each environment
 * (test, live) keeps its own key in its own data, so a live build that pins the
 * live public key rejects answers from test.
 */

export interface SigningKey {
  id: string;
  slot?: string | null;
  kid: string;
  public_jwk: JsonWebKey;
  private_jwk?: JsonWebKey;
  hmac_secret?: string;
  date_retired?: string | null;
}

export interface PublicKey {
  kid: string;
  alg: "EdDSA";
  crv: "Ed25519";
  x: string;
}

export interface SignedAnswer {
  data: string;
  sig: string;
  kid: string;
}

const ALGORITHM = { name: "Ed25519" } as const;
const LISTED_AFTER_RETIRING_MS = 30 * 86_400_000;

function keysPath(req: Pick<SwellRequest, "appId">): string {
  return `/apps/${req.appId}/signing-keys`;
}

function base64(bytes: ArrayBuffer | Uint8Array): string {
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let text = "";
  for (const byte of view) {
    text += String.fromCharCode(byte);
  }
  return btoa(text);
}

/** The key that signs now, made on first use. */
export async function currentSigningKey(req: SwellRequest): Promise<SigningKey> {
  const page: Page<SigningKey> | null = await req.swell.get(keysPath(req), {
    where: { slot: "current" },
    limit: 1,
  });

  if (page?.results?.[0]) {
    return page.results[0];
  }

  const pair = (await crypto.subtle.generateKey(ALGORITHM, true, ["sign", "verify"])) as CryptoKeyPair;
  const [publicJwk, privateJwk] = await Promise.all([
    crypto.subtle.exportKey("jwk", pair.publicKey) as Promise<JsonWebKey>,
    crypto.subtle.exportKey("jwk", pair.privateKey) as Promise<JsonWebKey>,
  ]);

  try {
    return (await req.swell.post(keysPath(req), {
      slot: "current",
      kid: randomToken(9),
      public_jwk: publicJwk,
      private_jwk: privateJwk,
    })) as SigningKey;
  } catch (err) {
    // Another request made it first; use theirs
    if (!isUniqueViolation(err, "slot")) {
      throw err;
    }

    const again: Page<SigningKey> | null = await req.swell.get(keysPath(req), {
      where: { slot: "current" },
      limit: 1,
    });

    if (!again?.results?.[0]) {
      throw err;
    }

    return again.results[0];
  }
}

/** Signs an answer with the current key. */
export async function signAnswer(req: SwellRequest, answer: unknown): Promise<SignedAnswer> {
  const key = await currentSigningKey(req);

  if (!key.private_jwk) {
    throw new Error("The signing key has no private part");
  }

  const privateKey = await crypto.subtle.importKey("jwk", key.private_jwk, ALGORITHM, false, ["sign"]);
  const bytes = new TextEncoder().encode(JSON.stringify(answer));
  const signature = await crypto.subtle.sign(ALGORITHM, privateKey, bytes);

  return { data: base64(bytes), sig: base64(signature), kid: key.kid };
}

/** Public keys clients may check signatures with: the current one, plus keys retired in the last 30 days. */
export async function publicKeys(req: SwellRequest): Promise<PublicKey[]> {
  await currentSigningKey(req);

  const page: Page<SigningKey> | null = await req.swell.get(keysPath(req), {
    limit: 20,
    sort: "date_created desc",
  });
  const since = Date.now() - LISTED_AFTER_RETIRING_MS;

  return (page?.results ?? [])
    .filter((key) => !key.date_retired || new Date(key.date_retired).getTime() > since)
    .map((key) => ({ kid: key.kid, alg: "EdDSA", crv: "Ed25519", x: String(key.public_jwk.x ?? "") }));
}

/**
 * Starts signing with a new key. The old one is kept, retired, so answers it
 * signed can still be checked for 30 days.
 */
export async function rotateSigningKey(req: SwellRequest): Promise<SigningKey> {
  const current = await currentSigningKey(req);

  // A slot of its own keeps `slot` unique without relying on how nulls index
  await req.swell.put(`${keysPath(req)}/${current.id}`, {
    slot: `retired-${current.id}`,
    date_retired: new Date().toISOString(),
  });

  return currentSigningKey(req);
}

/**
 * A secret for the app's own short-lived links (update packages), kept on the
 * current signing key's record and made on first use. Never leaves the app.
 */
export async function linkSecret(req: SwellRequest): Promise<string> {
  const key = await currentSigningKey(req);

  if (key.hmac_secret) {
    return key.hmac_secret;
  }

  // Only the first writer's secret sticks
  await req.swell.put(`${keysPath(req)}/${key.id}`, {
    hmac_secret: randomToken(32),
    where: { hmac_secret: { $exists: false } },
  });

  const fresh = (await req.swell.get(`${keysPath(req)}/${key.id}`)) as SigningKey | null;

  if (!fresh?.hmac_secret) {
    throw new Error("Could not set up the link secret");
  }

  return fresh.hmac_secret;
}

function base64url(bytes: ArrayBuffer | Uint8Array): string {
  return base64(bytes).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function hmac(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return base64url(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(text)));
}

/** A signed, expiring token for one of the app's own links. */
export async function makeLinkToken(req: SwellRequest, claims: Record<string, unknown>, seconds: number): Promise<string> {
  const body = base64url(new TextEncoder().encode(JSON.stringify({ ...claims, e: Math.floor(Date.now() / 1000) + seconds })));
  return `${body}.${await hmac(await linkSecret(req), body)}`;
}

/** The token's claims, or null when it's forged, malformed or expired. */
export async function readLinkToken(req: SwellRequest, token: unknown): Promise<Record<string, any> | null> {
  if (typeof token !== "string" || token.length > 2000) {
    return null;
  }

  const [body, signature] = token.split(".");

  if (!body || !signature || !safeEqual(signature, await hmac(await linkSecret(req), body))) {
    return null;
  }

  try {
    const claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(body.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0))));
    return typeof claims?.e === "number" && claims.e > Date.now() / 1000 ? claims : null;
  } catch {
    return null;
  }
}
