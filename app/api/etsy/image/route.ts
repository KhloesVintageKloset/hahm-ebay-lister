import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/api-guard";
import { withDeadline } from "@/lib/network";
import { ETSY_COOKIE, etsyAccess, etsyCookieOptions, etsyError, etsyRequest } from "@/lib/etsy/client";

export const maxDuration = 60;

// Adds ONE photo to an Etsy draft (one per request keeps each body small).
export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;
  return withDeadline(50_000, async () => {
    try {
      const b = (await req.json()) as { listingId?: string; rank?: number; mediaType?: string; data?: string };
      if (!/^\d+$/.test(String(b.listingId || "")) || !b.data)
        return NextResponse.json({ ok: false, error: "Missing draft or photo." }, { status: 400 });
      const a = await etsyAccess(req.cookies.get(ETSY_COOKIE)?.value);
      if (!a) return NextResponse.json({ ok: false, error: "Connect Etsy first." }, { status: 401 });
      const bytes = Buffer.from(String(b.data).replace(/^data:[^,]+,/, ""), "base64");
      const form = new FormData();
      form.append("image", new Blob([bytes], { type: b.mediaType || "image/jpeg" }), `photo-${b.rank || 1}.jpg`);
      form.append("rank", String(Math.max(1, Math.min(10, Number(b.rank) || 1))));
      const r = await etsyRequest(a.token, "POST", `/application/shops/${a.shopId}/listings/${b.listingId}/images`, { form });
      const res = r.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ ok: false, error: etsyError(r) }, { status: 422 });
      if (a.renewed) res.cookies.set(ETSY_COOKIE, a.renewed, etsyCookieOptions);
      return res;
    } catch (e) {
      return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
    }
  });
}
