import type { Context } from "hono";
import type { Env, Role } from "../types";

type AuthContext = Context<{ Bindings: Env; Variables: { role: Role } }>;

function encodeKey(key: string): Uint8Array {
  return new TextEncoder().encode(key);
}

export async function timingSafeEqual(a: string, b: string): Promise<boolean> {
  const aBytes = encodeKey(a);
  const bBytes = encodeKey(b);
  if (aBytes.length !== bBytes.length) {
    return false;
  }
  const aKey = await crypto.subtle.importKey(
    "raw",
    aBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const aSig = await crypto.subtle.sign("HMAC", aKey, aBytes);
  const bSig = await crypto.subtle.sign("HMAC", aKey, bBytes);
  const aView = new Uint8Array(aSig);
  const bView = new Uint8Array(bSig);
  if (aView.length !== bView.length) {
    return false;
  }
  let result = 0;
  for (let i = 0; i < aView.length; i++) {
    result |= aView[i] ^ bView[i];
  }
  return result === 0;
}

export async function validateKey(
  c: AuthContext,
  key: string,
): Promise<Role | null> {
  if (!key) {
    return null;
  }
  const { OWNER_ACCESS_KEY, DIETITIAN_ACCESS_KEY } = c.env;
  if (OWNER_ACCESS_KEY && (await timingSafeEqual(key, OWNER_ACCESS_KEY))) {
    return "owner";
  }
  if (
    DIETITIAN_ACCESS_KEY &&
    (await timingSafeEqual(key, DIETITIAN_ACCESS_KEY))
  ) {
    return "dietitian";
  }
  // Dev-only fallback: under the local dev server, treat any request as the
  // owner so you don't need an access key. Stripped from production builds.
  if (__DEV_AUTH_BYPASS__) {
    return "owner";
  }
  return null;
}

export function getAccessKey(c: AuthContext): string | null {
  return c.req.header("X-Access-Key") ?? null;
}
