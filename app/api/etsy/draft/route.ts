import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { guardApiRequest } from "@/lib/api-guard";
import { withDeadline } from "@/lib/network";
import {
  cleanTags,
  ETSY_COOKIE,
  etsyAccess,
  etsyCookieOptions,
  etsyError,
  etsyRequest,
  whenMadeFrom,
} from "@/lib/etsy/client";

export const maxDuration = 60;

const bodySchema = z.object({
  title: z.string().trim().min(1).max(140),
  description: z.string().trim().min(1),
  price: z.number().positive().max(1_000_000),
  whenMade: z.string().optional(),
  taxonomyId: z.number().int().positive(),
  shippingProfileId: z.string().min(1),
  returnPolicyId: z.string().min(1),
  // Etsy requires a processing profile on every physical listing.
  readinessStateId: z.string().regex(/^[1-9]\d*$/, "Pick a processing time first."),
  tags: z.array(z.string()).optional(),
  materials: z.array(z.string()).optional(),
  weightKg: z.number().positive().optional(),
  lengthCm: z.number().positive().optional(),
  widthCm: z.number().positive().optional(),
  heightCm: z.number().positive().optional(),
});

// Creates the listing as a DRAFT in the seller's Etsy shop. Nothing goes live;
// the seller reviews and publishes it in Etsy's Shop Manager.
export async function POST(req: NextRequest) {
  const denied = guardApiRequest(req);
  if (denied) return denied;
  return withDeadline(50_000, async () => {
    try {
      const b = bodySchema.parse(await req.json());
      const a = await etsyAccess(req.cookies.get(ETSY_COOKIE)?.value);
      if (!a) return NextResponse.json({ ok: false, error: "Connect Etsy first." }, { status: 401 });
      const payload: Record<string, unknown> = {
        quantity: 1,
        title: b.title,
        description: b.description,
        price: Math.round(b.price * 100) / 100,
        who_made: "someone_else",
        when_made: whenMadeFrom(b.whenMade),
        taxonomy_id: b.taxonomyId,
        is_supply: false,
        type: "physical",
        shipping_profile_id: Number(b.shippingProfileId),
        return_policy_id: Number(b.returnPolicyId),
        readiness_state_id: Number(b.readinessStateId),
        tags: cleanTags(b.tags),
        materials: (b.materials || []).map((m) => m.trim()).filter(Boolean).slice(0, 13),
      };
      if (b.weightKg) Object.assign(payload, { item_weight: b.weightKg, item_weight_unit: "kg" });
      if (b.lengthCm && b.widthCm && b.heightCm)
        Object.assign(payload, {
          item_length: b.lengthCm,
          item_width: b.widthCm,
          item_height: b.heightCm,
          item_dimensions_unit: "cm",
        });
      const r = await etsyRequest(a.token, "POST", `/application/shops/${a.shopId}/listings`, { json: payload });
      const res = r.ok
        ? NextResponse.json({ ok: true, listingId: String(r.json?.listing_id), url: `https://www.etsy.com/your/shops/me/listing-editor/edit/${r.json?.listing_id}` })
        : NextResponse.json({ ok: false, error: etsyError(r) }, { status: 422 });
      if (a.renewed) res.cookies.set(ETSY_COOKIE, a.renewed, etsyCookieOptions);
      return res;
    } catch (e) {
      const msg = e instanceof z.ZodError ? e.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") : (e as Error).message;
      return NextResponse.json({ ok: false, error: msg }, { status: 400 });
    }
  });
}
