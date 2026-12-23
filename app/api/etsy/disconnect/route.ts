import { NextRequest, NextResponse } from "next/server";
import { guardApiRequest } from "@/lib/api-guard";
import { ETSY_COOKIE } from "@/lib/etsy/client";

export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;
  const res = NextResponse.json({ ok: true });
  res.cookies.delete(ETSY_COOKIE);
  return res;
}
