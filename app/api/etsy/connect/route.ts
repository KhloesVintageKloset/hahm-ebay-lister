import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/api-guard";
import { buildEtsyAuthorizeUrl, ETSY_PKCE_COOKIE, isEtsyConfigured, newPkce } from "@/lib/etsy/client";

export const dynamic = "force-dynamic";

// Starts the Etsy sign-in. Returns the Etsy consent URL; the PKCE verifier and
// state ride in a short-lived httpOnly cookie until /api/etsy/callback.
export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;
  if (!isEtsyConfigured())
    return NextResponse.json(
      { ok: false, error: "Add ETSY_KEYSTRING and ETSY_SHARED_SECRET in Vercel, then redeploy." },
      { status: 400 },
    );
  const { verifier, challenge, state } = newPkce();
  const res = NextResponse.json({ ok: true, url: buildEtsyAuthorizeUrl(req.nextUrl.origin, challenge, state) });
  res.cookies.set(ETSY_PKCE_COOKIE, `${state}.${verifier}`, {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 15 * 60,
  });
  return res;
}
