import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/api-guard";
import { withDeadline } from "@/lib/network";
import { validationMessage } from "@/lib/validation";
import { EBAY_COOKIE, accessTokenFromCookie, openConnection } from "@/lib/ebay/session";
import { cancelEbayListing, createEbayListing } from "@/lib/ebay/listing";

export const maxDuration = 60;

// HAHM 2.2: check a listing with eBay, schedule it, or cancel a scheduled one.
export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;
  return withDeadline(55_000, async () => {
    const fail = (error: string, status: number) => NextResponse.json({ ok: false, problems: [error] }, { status });
    try {
      const body = await req.json().catch(() => null);
      const cookie = req.cookies.get(EBAY_COOKIE)?.value;
      const conn = await openConnection(cookie);
      if (!conn) return fail("Connect eBay first.", 401);
      if (!conn.listing) return fail("Reconnect eBay once, at the top of this page, to allow scheduling.", 403);
      const token = (await accessTokenFromCookie(cookie))!;
      if (body?.mode === "cancel") return NextResponse.json(await cancelEbayListing(token, body.listingId));
      if (body?.mode !== "check" && body?.mode !== "schedule") return fail("Invalid request.", 400);
      return NextResponse.json(await createEbayListing(token, body));
    } catch (e) {
      return fail(validationMessage(e), 502);
    }
  });
}
