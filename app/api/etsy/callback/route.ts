import { NextRequest, NextResponse } from "next/server";
import { rateLimitRequest } from "@/lib/api-guard";
import {
  ETSY_COOKIE,
  ETSY_PKCE_COOKIE,
  etsyCookieOptions,
  exchangeEtsyCode,
  sealEtsy,
  shopIdForToken,
} from "@/lib/etsy/client";

export const dynamic = "force-dynamic";

function back(req: NextRequest, q: string): URL {
  return new URL("/deliver?" + q, process.env.APP_URL || req.nextUrl.origin);
}

// Etsy sends the seller back here after they approve HAHM.
export async function GET(req: NextRequest) {
  const limited = rateLimitRequest(req);
  if (limited) return limited;
  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const [expected, verifier] = (req.cookies.get(ETSY_PKCE_COOKIE)?.value || "").split(".");
  if (!code) return NextResponse.redirect(back(req, "etsy=declined"));
  if (!state || state !== expected || !verifier)
    return NextResponse.redirect(back(req, "etsy=error&msg=Sign-in+expired.+Try+again."));
  try {
    const t = await exchangeEtsyCode(code, verifier, req.nextUrl.origin);
    const shopId = await shopIdForToken(t.access_token);
    const res = NextResponse.redirect(back(req, "etsy=connected"));
    res.cookies.set(ETSY_COOKIE, sealEtsy({ refreshToken: t.refresh_token, shopId, savedAt: Date.now() }), etsyCookieOptions);
    res.cookies.delete(ETSY_PKCE_COOKIE);
    return res;
  } catch (e) {
    return NextResponse.redirect(back(req, "etsy=error&msg=" + encodeURIComponent((e as Error).message)));
  }
}
