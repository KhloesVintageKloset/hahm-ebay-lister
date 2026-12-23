import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/api-guard";
import { withDeadline } from "@/lib/network";
import {
  ETSY_COOKIE,
  etsyAccess,
  etsyCookieOptions,
  etsyError,
  etsyRequest,
  etsyTaxonomy,
  processingOptions,
} from "@/lib/etsy/client";

export const maxDuration = 60;

// The seller's shipping profiles, return policies and Etsy's category list.
export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;
  return withDeadline(50_000, async () => {
    try {
      const a = await etsyAccess(req.cookies.get(ETSY_COOKIE)?.value);
      if (!a) return NextResponse.json({ ok: false, error: "Connect Etsy first." }, { status: 401 });
      const [ship, ret, ready, nodes] = await Promise.all([
        etsyRequest(a.token, "GET", `/application/shops/${a.shopId}/shipping-profiles`),
        etsyRequest(a.token, "GET", `/application/shops/${a.shopId}/policies/return`),
        etsyRequest(a.token, "GET", `/application/shops/${a.shopId}/readiness-state-definitions?limit=100`),
        etsyTaxonomy(a.token),
      ]);
      if (!ship.ok) throw new Error(etsyError(ship));
      if (!ret.ok) throw new Error(etsyError(ret));
      if (!ready.ok) throw new Error(etsyError(ready));
      const res = NextResponse.json({
        ok: true,
        shipping: (ship.json?.results ?? []).map((p: any) => ({ id: String(p.shipping_profile_id), name: String(p.title || p.shipping_profile_id) })),
        returns: (ret.json?.results ?? []).map((p: any) => ({
          id: String(p.return_policy_id),
          name: p.accepts_returns ? `Accepts returns (${p.return_deadline} days)` : "No returns",
        })),
        processing: processingOptions(ready.json?.results),
        taxonomy: nodes,
      });
      if (a.renewed) res.cookies.set(ETSY_COOKIE, a.renewed, etsyCookieOptions);
      return res;
    } catch (e) {
      return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 502 });
    }
  });
}
