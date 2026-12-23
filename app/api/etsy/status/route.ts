import { NextRequest, NextResponse } from "next/server";
import { ETSY_COOKIE, isEtsyConfigured, openEtsy } from "@/lib/etsy/client";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  let connected = false;
  try {
    connected = Boolean(openEtsy(req.cookies.get(ETSY_COOKIE)?.value));
  } catch {
    connected = false;
  }
  return NextResponse.json({ configured: isEtsyConfigured(), connected });
}
