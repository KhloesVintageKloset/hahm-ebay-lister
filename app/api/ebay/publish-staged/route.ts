import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/api-guard";
import { withDeadline } from "@/lib/network";
import { EBAY_COOKIE, accessTokenFromCookie } from "@/lib/ebay/session";
import { publishStagedOffer } from "@/lib/ebay/publish";

export const maxDuration = 60;

// HAHM 1.2: makes a listing that was prepared (staged) on eBay go live.
export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;
  return withDeadline(50_000, async () => {
    try {
      const { sku } = (await req.json()) as { sku?: string };
      const token = await accessTokenFromCookie(req.cookies.get(EBAY_COOKIE)?.value);
      if (!token) return NextResponse.json({ success: false, error: "Connect eBay first." }, { status: 401 });
      const r = await publishStagedOffer(token, String(sku || ""));
      return NextResponse.json(r, { status: r.success ? 200 : 422 });
    } catch (e) {
      return NextResponse.json({ success: false, error: (e as Error).message }, { status: 500 });
    }
  });
}
