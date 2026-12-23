// HAHM 1.2 — Etsy Open API v3: OAuth (PKCE), an encrypted connection cookie,
// and the few calls HAHM needs to create DRAFT listings in the seller's shop.
//
// Environment variables (set in Vercel → Settings → Environment Variables):
//   ETSY_KEYSTRING      — the app's keystring (also the OAuth client_id)
//   ETSY_SHARED_SECRET  — the app's shared secret (sent as keystring:secret)
//   SESSION_SECRET      — same one eBay uses; encrypts the Etsy connection
//   APP_URL             — e.g. https://your-app.vercel.app (callback base)
// The Etsy app's callback URL must be APP_URL + /api/etsy/callback.

import crypto from "crypto";
import { boundedFetch } from "@/lib/network";

export const ETSY_API = "https://api.etsy.com/v3";
export const ETSY_CONNECT_URL = "https://www.etsy.com/oauth/connect";
export const ETSY_TOKEN_URL = "https://api.etsy.com/v3/public/oauth/token";
export const ETSY_SCOPES = "listings_r listings_w shops_r";
export const ETSY_COOKIE = "etsy_conn";
export const ETSY_PKCE_COOKIE = "etsy_pkce";
export const ETSY_COOKIE_MAX_AGE = 90 * 24 * 60 * 60; // Etsy refresh tokens last 90 days

export function isEtsyConfigured(): boolean {
  return Boolean(process.env.ETSY_KEYSTRING && process.env.ETSY_SHARED_SECRET);
}

function keystring(): string {
  const k = process.env.ETSY_KEYSTRING;
  if (!k) throw new Error("ETSY_KEYSTRING is not set in Vercel.");
  return k.trim();
}

export function apiKeyHeader(): string {
  const s = process.env.ETSY_SHARED_SECRET;
  if (!s) throw new Error("ETSY_SHARED_SECRET is not set in Vercel.");
  return `${keystring()}:${s.trim()}`;
}

export function callbackUrl(origin: string): string {
  return new URL("/api/etsy/callback", process.env.APP_URL || origin).toString();
}

// ── PKCE ─────────────────────────────────────────────────────────────────────
const b64url = (b: Buffer) => b.toString("base64url");
export function newPkce(): { verifier: string; challenge: string; state: string } {
  const verifier = b64url(crypto.randomBytes(48));
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  return { verifier, challenge, state: b64url(crypto.randomBytes(16)) };
}

export function buildEtsyAuthorizeUrl(origin: string, challenge: string, state: string): string {
  const p = new URLSearchParams({
    response_type: "code",
    redirect_uri: callbackUrl(origin),
    scope: ETSY_SCOPES,
    client_id: keystring(),
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `${ETSY_CONNECT_URL}?${p.toString()}`;
}

// ── Encrypted connection cookie ──────────────────────────────────────────────
export interface EtsyConnection {
  refreshToken: string;
  shopId: string;
  savedAt: number;
}

function key(): Buffer {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32)
    throw new Error("SESSION_SECRET must be set (32+ characters) in Vercel.");
  return crypto.createHash("sha256").update("etsy:" + secret).digest();
}

export function sealEtsy(conn: EtsyConnection): string {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(JSON.stringify(conn), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url");
}

export function openEtsy(sealed: string | undefined): EtsyConnection | null {
  if (!sealed) return null;
  try {
    const raw = Buffer.from(sealed, "base64url");
    const d = crypto.createDecipheriv("aes-256-gcm", key(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const pt = Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8");
    const conn = JSON.parse(pt) as EtsyConnection;
    if (!conn.refreshToken) return null;
    if (Date.now() - (conn.savedAt || 0) > ETSY_COOKIE_MAX_AGE * 1000) return null;
    return conn;
  } catch {
    return null;
  }
}

export const etsyCookieOptions = {
  httpOnly: true,
  secure: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: ETSY_COOKIE_MAX_AGE,
};

// ── Tokens ───────────────────────────────────────────────────────────────────
interface EtsyToken {
  access_token: string;
  refresh_token: string;
  expires_in: number;
}

async function postToken(body: Record<string, string>): Promise<EtsyToken> {
  const r = await boundedFetch(ETSY_TOKEN_URL, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(body).toString(),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Etsy sign-in failed (${r.status}): ${text.slice(0, 300)}`);
  return JSON.parse(text) as EtsyToken;
}

export function exchangeEtsyCode(code: string, verifier: string, origin: string) {
  return postToken({
    grant_type: "authorization_code",
    client_id: keystring(),
    redirect_uri: callbackUrl(origin),
    code,
    code_verifier: verifier,
  });
}

// Etsy rotates the refresh token on every refresh, so callers must store the
// new connection the result returns.
const accessCache = new Map<string, { token: string; expiresAt: number }>();

export async function etsyAccess(
  sealed: string | undefined,
): Promise<{ token: string; shopId: string; renewed?: string } | null> {
  const conn = openEtsy(sealed);
  if (!conn) return null;
  const hit = accessCache.get(conn.refreshToken);
  if (hit && hit.expiresAt > Date.now()) return { token: hit.token, shopId: conn.shopId };
  const t = await postToken({
    grant_type: "refresh_token",
    client_id: keystring(),
    refresh_token: conn.refreshToken,
  });
  const next: EtsyConnection = { refreshToken: t.refresh_token || conn.refreshToken, shopId: conn.shopId, savedAt: Date.now() };
  if (accessCache.size > 50) accessCache.clear();
  accessCache.set(next.refreshToken, {
    token: t.access_token,
    expiresAt: Date.now() + Math.max(60, (t.expires_in ?? 3600) - 300) * 1000,
  });
  return { token: t.access_token, shopId: next.shopId, renewed: sealEtsy(next) };
}

// ── API calls ────────────────────────────────────────────────────────────────
export async function etsyRequest(
  token: string,
  method: string,
  path: string,
  init: { json?: unknown; form?: FormData } = {},
): Promise<{ ok: boolean; status: number; json: any; text: string }> {
  const headers: Record<string, string> = {
    "x-api-key": apiKeyHeader(),
    Authorization: `Bearer ${token}`,
  };
  let body: BodyInit | undefined;
  if (init.json !== undefined) {
    headers["Content-Type"] = "application/json";
    body = JSON.stringify(init.json);
  } else if (init.form) body = init.form;
  const r = await boundedFetch(ETSY_API + path, { method, headers, body });
  const text = await r.text();
  let json: any = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON */
  }
  return { ok: r.ok, status: r.status, json, text };
}

export function etsyError(r: { status: number; json: any; text: string }): string {
  const msg = r.json?.error || r.json?.message || r.text || "";
  return `Etsy said (${r.status}): ${String(msg).slice(0, 300)}`;
}

// The signed-in seller's shop. The access token starts with the user id.
export async function shopIdForToken(token: string): Promise<string> {
  const r = await etsyRequest(token, "GET", "/application/users/me");
  if (!r.ok) throw new Error(etsyError(r));
  if (r.json?.shop_id) return String(r.json.shop_id);
  const userId = String(r.json?.user_id || token.split(".")[0]);
  const s = await etsyRequest(token, "GET", `/application/users/${userId}/shops`);
  if (!s.ok || !s.json?.shop_id) throw new Error("This Etsy account doesn't have a shop.");
  return String(s.json.shop_id);
}

// ── Mapping helpers ──────────────────────────────────────────────────────────
// Etsy's when_made values for vintage (20+ years old) items.
export function whenMadeFrom(text: string | undefined): string {
  const t = String(text || "").toLowerCase();
  const year = Number((t.match(/(1[6-9]\d\d|20[0-2]\d)/) || [])[1]);
  if (/before\s*1700/.test(t)) return "before_1700";
  if (!year) return "before_2007";
  if (year < 1700) return "before_1700";
  if (year < 1800) return "1700s";
  if (year < 1900) return "1800s";
  if (year < 2000) return `${Math.floor(year / 10) * 10}s`;
  if (year <= 2006) return "2000_2006";
  return "before_2007";
}

// Etsy tags: at most 13, each at most 20 characters, letters/numbers/spaces.
export function cleanTags(tags: unknown): string[] {
  const out: string[] = [];
  for (const raw of Array.isArray(tags) ? tags : String(tags || "").split(",")) {
    const t = String(raw).replace(/[^\p{L}\p{N} '\-]/gu, " ").replace(/\s+/g, " ").trim();
    if (t && t.length <= 20 && !out.some((x) => x.toLowerCase() === t.toLowerCase())) out.push(t);
    if (out.length === 13) break;
  }
  return out;
}

export interface TaxonomyNode {
  id: number;
  name: string;
  path: string;
}
let taxonomyCache: { at: number; nodes: TaxonomyNode[] } | null = null;
export async function etsyTaxonomy(token: string): Promise<TaxonomyNode[]> {
  if (taxonomyCache && Date.now() - taxonomyCache.at < 12 * 3600_000) return taxonomyCache.nodes;
  const r = await etsyRequest(token, "GET", "/application/seller-taxonomy/nodes");
  if (!r.ok) throw new Error(etsyError(r));
  const nodes: TaxonomyNode[] = [];
  const walk = (list: any[], parents: string[]) => {
    for (const n of list || []) {
      const path = [...parents, n.name];
      if (!n.children?.length) nodes.push({ id: Number(n.id), name: String(n.name), path: path.join(" > ") });
      walk(n.children, path);
    }
  };
  walk(r.json?.results ?? [], []);
  taxonomyCache = { at: Date.now(), nodes };
  return nodes;
}

// Best leaf category for words like "Home & Living > Home Decor > Figurines".
export function guessTaxonomy(nodes: TaxonomyNode[], hint: string): TaxonomyNode | null {
  const words = String(hint || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  if (!words.length) return null;
  let best: TaxonomyNode | null = null;
  let bestScore = 0;
  for (const n of nodes) {
    const hay = n.path.toLowerCase();
    let score = 0;
    for (const w of words) if (hay.includes(w)) score += n.name.toLowerCase().includes(w) ? 3 : 1;
    if (score > bestScore) {
      bestScore = score;
      best = n;
    }
  }
  return best;
}

// HAHM 1.4: the shop's processing profiles, "ready to ship" ones first because
// every item is already on hand.
export function processingOptions(rows: any): { id: string; name: string }[] {
  const ready = (p: any) => (p?.readiness_state === "ready_to_ship" ? 0 : 1);
  return (Array.isArray(rows) ? rows : [])
    .filter((p: any) => p?.readiness_state_id)
    .sort((x: any, y: any) => ready(x) - ready(y))
    .map((p: any) => {
      const days = p.processing_days_display_label || `${p.min_processing_days} - ${p.max_processing_days} days`;
      return { id: String(p.readiness_state_id), name: `${ready(p) === 0 ? "Ready to ship" : "Made to order"} (${days})` };
    });
}
