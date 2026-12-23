import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/api-guard";
import { accessTokenFromCookie, EBAY_COOKIE } from "@/lib/ebay/session";
import { createShipFromLocation } from "@/lib/ebay/publish";
import { canadianPostalCode } from "@/lib/deliver";
import { withDeadline } from "@/lib/network";

// HAHM 1.8: eBay needs one "ships from" location before it accepts a listing
// from an app. Creates it from the seller's postal code. Nothing is stored here.
export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;
  const body = await req.json().catch(() => null);
  const postalCode = canadianPostalCode(body?.postalCode);
  if (!postalCode)
    return NextResponse.json(
      { ok: false, error: "That doesn't look like a Canadian postal code. It should look like A1A 1A1." },
      { status: 400 },
    );
  return withDeadline(25_000, async () => {
    try {
      const token = await accessTokenFromCookie(req.cookies.get(EBAY_COOKIE)?.value);
      if (!token)
        return NextResponse.json({ ok: false, error: "Connect eBay first." }, { status: 401 });
      await createShipFromLocation(token, postalCode);
      return NextResponse.json({ ok: true });
    } catch (e) {
      return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 502 });
    }
  });
}
