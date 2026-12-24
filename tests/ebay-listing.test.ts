import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCreateInput, cancelEbayListing, checkedStart, createEbayListing, feeTotal, parcelSchema } from "@/lib/ebay/listing";
import * as publish from "@/lib/ebay/publish";
import { EBAY_MARKETPLACE_ID } from "@/lib/ebay/config";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/ebay/listing/route";
import { EBAY_COOKIE, sealConnection } from "@/lib/ebay/session";

const checked = {
  sku: "KVK1", listing: { title: "Swan", description: "<p>Hi</p>", condition_notes: "Lovely" },
  shipping: { fulfillmentPolicyId: "1", paymentPolicyId: "2", returnPolicyId: "3", locationKey: "KVK-SHIPS-FROM" },
  catId: "100", price: 32, photoUrls: ["https://i.ebayimg.com/a.jpg"], aspects: { Theme: ["Animals", "Abstract"] },
  condition: "USED_EXCELLENT", accepted: new Set([1000, 3000]),
};
const parcel = { type: "Box", kg: 1.5, cm: [30, 20, 20] };
const soon = () => new Date(Date.now() + 5 * 86400000).toISOString();
let sent: any[] = [];
let answer: any;
beforeEach(() => {
  sent = [];
  vi.spyOn(publish, "checkedListing").mockResolvedValue(checked as any);
  vi.stubGlobal("fetch", vi.fn(async (url: any, init: any) => {
    if (String(url).includes("/location/")) return Response.json({ location: { address: { postalCode: "T2X 1A1" } } });
    sent.push({ url: String(url), body: JSON.parse(init.body) });
    return Response.json(answer);
  }));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
const run = (mode: "check" | "schedule", startAt = soon()) => createEbayListing("t", { mode, parcel, startAt } as any);

describe("HAHM 2.2 eBay Listing API", () => {
  it("builds eBay's format", () => {
    const i = buildCreateInput(checked as any, parcelSchema.parse(parcel), "T2X 1A1", "2027-01-01T16:00:00.000Z");
    expect(i.marketplace).toBe(EBAY_MARKETPLACE_ID);
    expect(i.product.itemCondition).toEqual({ conditionId: "3000", conditionDescription: "Lovely" });
    expect(i.product.aspects).toEqual([{ name: "Theme", values: ["Animals", "Abstract"] }]);
    expect(i.listingItems.items[0].itemTerms.pricingTerms.fixedPrice).toBe("32.00");
    expect(i.listingTerms.lifecycleTerms).toEqual({ listingDurationInDays: "GTC", scheduledToStartAt: "2027-01-01T16:00:00.000Z" });
    expect(i.listingTerms.fulfillmentTerms.packageSpecifications.packageWeight).toEqual({ majorUnit: 1, minorUnit: 500 });
  });
  it("checking never posts, and reports fees", async () => {
    answer = { data: { createListing: { __typename: "CreateListingValidationSuccess", listingFees: [{ feeAmount: { value: "0.20" }, promotionalDiscount: { value: "0.20" } }, { feeAmount: { value: "0.10" } }], warnings: [] } } };
    const r = await run("check");
    expect(sent[0].body.variables.input.options.operationMode).toBe("VALIDATE");
    expect(r).toMatchObject({ ok: true, fees: 0.1, feesKnown: true });
    expect(r.listingId).toBeUndefined();
  });
  it("schedules with a start date and the same key on a retry", async () => {
    answer = { data: { createListing: { __typename: "CreateListingSuccess", listing: { listingId: "123456789012" } } } };
    const at = soon();
    const r = await run("schedule", at); await run("schedule", at);
    expect(r).toMatchObject({ ok: true, listingId: "123456789012", startAt: at });
    const [a, b] = sent.map((s) => s.body.variables.input);
    expect(a.options.operationMode).toBe("EXECUTE");
    expect(a.idempotencyKey).toMatch(/^[0-9a-f]{32}$/);
    expect(a.idempotencyKey).toBe(b.idempotencyKey);
    expect(a.listingTerms.lifecycleTerms.scheduledToStartAt).toBe(at);
  });
  it("refuses to go live now, in the past, or past 3 weeks", async () => {
    for (const d of ["", new Date().toISOString(), new Date(Date.now() + 22 * 86400000).toISOString()]) expect(() => checkedStart(d)).toThrow();
    await expect(run("schedule", "")).rejects.toThrow();
    expect(sent).toHaveLength(0);
  });
  it("explains a SKU that's already listed, and eBay's own errors", async () => {
    answer = { data: { createListing: { __typename: "CreateListingValidationError", violations: [{ violationCode: "LSTNG_SKU_IN_USE" }] } } };
    expect((await run("check")).problems[0]).toContain("already on one of your eBay listings");
    answer = { errors: [{ message: "Too many requests" }] };
    await expect(run("check")).rejects.toThrow("Too many requests");
  });
  it("cancels by listing number", async () => {
    answer = { data: { endListing: { __typename: "EndListingSuccess" } } };
    expect((await cancelEbayListing("t", "123456789012")).ok).toBe(true);
    await expect(cancelEbayListing("t", "nope")).rejects.toThrow();
  });
  it("adds up fees", () => expect(feeTotal(undefined)).toBe(0));
  it("asks older connections to reconnect", async () => {
    vi.stubEnv("APP_SECRET", "code"); vi.stubEnv("SESSION_SECRET", "s".repeat(40));
    const cookie = `${EBAY_COOKIE}=${await sealConnection({ refreshToken: "r", refreshExpiresAt: Date.now() + 1e6 })}`;
    const r = await POST(new NextRequest("https://hahm.test/api/ebay/listing", { method: "POST", headers: { "x-app-secret": "code", cookie }, body: JSON.stringify({ mode: "check" }) }));
    expect(r.status).toBe(403);
    expect((await r.json()).problems[0]).toContain("Reconnect eBay");
  });
});
