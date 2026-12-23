import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { guardApiRequest } from "@/lib/api-guard";
import { withDeadline } from "@/lib/network";
import { ETSY_COOKIE, etsyAccess, etsyCookieOptions } from "@/lib/etsy/client";
import { applyDetails } from "@/lib/etsy/details";

export const maxDuration = 60;

const id = z.string().regex(/^[1-9]\d*$/);
const bodySchema = z.object({
  listingId: id,
  sku: z.string().trim().min(1).max(32),
  price: z.number().positive().max(1_000_000),
  readinessStateId: id,
  taxonomyId: z.number().int().positive(),
  heightIn: z.number().positive().optional(),
  widthIn: z.number().positive().optional(),
  depthIn: z.number().positive().optional(),
  materials: z.array(z.string()).max(20).optional(),
  attributes: z.record(z.string(), z.union([z.string(), z.array(z.string())])).optional(),
});

// Fills the SKU, sizes, materials and other attribute boxes on a new Etsy draft.
export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;
  return withDeadline(50_000, async () => {
    try {
      const b = bodySchema.parse(await req.json());
      const a = await etsyAccess(req.cookies.get(ETSY_COOKIE)?.value);
      if (!a) return NextResponse.json({ ok: false, error: "Connect Etsy first." }, { status: 401 });
      const res = NextResponse.json({ ok: true, ...(await applyDetails(a.token, a.shopId, b)) });
      if (a.renewed) res.cookies.set(ETSY_COOKIE, a.renewed, etsyCookieOptions);
      return res;
    } catch (e) {
      const msg = e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : (e as Error).message;
      return NextResponse.json({ ok: false, error: msg }, { status: 400 });
    }
  });
}
