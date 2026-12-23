import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { ETSY_COOKIE, processingOptions, sealEtsy } from "@/lib/etsy/client";

const body = {
  title: "Swan", description: "Glass swan", price: 42, whenMade: "Before 2007", taxonomyId: 7,
  shippingProfileId: "11", returnPolicyId: "22", readinessStateId: "33", tags: ["swan"], materials: ["Glass"], weightKg: 1,
};
const calls: { url: string; init: any }[] = [];

function req(path: string, json: unknown) {
  return new NextRequest("https://hahm.test" + path, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-app-secret": "code",
      cookie: `${ETSY_COOKIE}=${sealEtsy({ refreshToken: "1.r" + Math.random(), shopId: "99", savedAt: Date.now() })}`,
    },
    body: JSON.stringify(json),
  });
}

beforeEach(() => {
  calls.length = 0;
  vi.stubEnv("APP_SECRET", "code");
  vi.stubEnv("SESSION_SECRET", "s".repeat(40));
  vi.stubEnv("ETSY_KEYSTRING", "k");
  vi.stubEnv("ETSY_SHARED_SECRET", "x");
  vi.stubGlobal("fetch", vi.fn(async (url: any, init: any) => {
    const u = String(url);
    calls.push({ url: u, init });
    const ok = (j: unknown) => new Response(JSON.stringify(j), { status: 200 });
    if (u.includes("/oauth/token")) return ok({ access_token: "1.a", refresh_token: "1.n", expires_in: 3600 });
    if (u.includes("/readiness-state-definitions")) return ok({ results: [
      { readiness_state_id: 5, readiness_state: "made_to_order", min_processing_days: 3, max_processing_days: 5 },
      { readiness_state_id: 33, readiness_state: "ready_to_ship", processing_days_display_label: "1 - 2 days" },
    ] });
    if (u.endsWith("/listings")) return ok({ listing_id: 123 });
    return ok({ results: [] });
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("HAHM 1.4 Etsy processing time", () => {
  it("handles a shop with no profiles", () => {
    expect(processingOptions(undefined)).toEqual([]);
  });
  it("offers the shop's processing profiles", async () => {
    const { POST } = await import("@/app/api/etsy/options/route");
    const j = await (await POST(req("/api/etsy/options", {}))).json();
    expect(j.ok).toBe(true);
    expect(j.processing).toEqual([
      { id: "33", name: "Ready to ship (1 - 2 days)" },
      { id: "5", name: "Made to order (3 - 5 days)" },
    ]);
  });
  it("sends readiness_state_id with the draft", async () => {
    const { POST } = await import("@/app/api/etsy/draft/route");
    const j = await (await POST(req("/api/etsy/draft", body))).json();
    expect(j).toMatchObject({ ok: true, listingId: "123" });
    const sent = JSON.parse(calls.find((c) => c.url.endsWith("/listings"))!.init.body);
    expect(sent).toMatchObject({ readiness_state_id: 33, shipping_profile_id: 11, return_policy_id: 22, when_made: "before_2007" });
  });
  it("asks for a processing time instead of calling Etsy without one", async () => {
    const { POST } = await import("@/app/api/etsy/draft/route");
    const res = await POST(req("/api/etsy/draft", { ...body, readinessStateId: "" }));
    expect(res.status).toBe(400);
    expect(calls.some((c) => c.url.endsWith("/listings"))).toBe(false);
  });
});
