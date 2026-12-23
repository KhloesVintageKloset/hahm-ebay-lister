import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { applyDetails, planAttributes } from "@/lib/etsy/details";

const props: any[] = [
  { property_id: 1, display_name: "Height", supports_attributes: true, scales: [{ scale_id: 4, display_name: "Centimeters" }, { scale_id: 5, display_name: "Inches" }], possible_values: [] },
  { property_id: 2, display_name: "Width", supports_attributes: true, scales: [{ scale_id: 5, display_name: "Inches" }], possible_values: [] },
  { property_id: 3, display_name: "Materials", supports_attributes: true, is_multivalued: true, max_values_allowed: 5, possible_values: [{ value_id: 70, name: "Glass" }, { value_id: 71, name: "Wood" }] },
  { property_id: 4, display_name: "Primary color", supports_attributes: true, possible_values: [{ value_id: 80, name: "Green" }] },
];
const d = { listingId: "123", sku: "KVK202255", price: 42, readinessStateId: "33", taxonomyId: 7, heightIn: 6, widthIn: 4, depthIn: 4.5, materials: ["glass", "Unobtainium"], attributes: { "Primary colour": "green" } };
const calls: { method: string; url: string; body: any }[] = [];
let failHeight = false;

beforeEach(() => {
  calls.length = 0;
  failHeight = false;
  vi.stubEnv("ETSY_KEYSTRING", "k");
  vi.stubEnv("ETSY_SHARED_SECRET", "x");
  vi.stubGlobal("fetch", vi.fn(async (url: any, init: any) => {
    const u = String(url);
    calls.push({ method: init.method, url: u, body: init.body ? JSON.parse(init.body) : null });
    if (failHeight && u.endsWith("/properties/1")) return new Response('{"error":"no"}', { status: 400 });
    return new Response(JSON.stringify(u.endsWith("/nodes/7/properties") ? { results: props } : {}), { status: 200 });
  }));
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it("matches sizes to inches and words to Etsy's own values", () => {
  const p = planAttributes(props, d);
  expect(p.writes.map((w) => [w.label, w.body])).toEqual([
    ["Height", { value_ids: [], values: ["6"], scale_id: 5 }],
    ["Width", { value_ids: [], values: ["4"], scale_id: 5 }],
    ["Materials", { value_ids: [70], values: ["Glass"] }],
    ["Primary colour", { value_ids: [80], values: ["Green"] }],
  ]);
  expect(p.skipped).toEqual(["Depth", "Materials (Unobtainium)"]);
});

it("saves the SKU at the listing's price and carries on past one failure", async () => {
  failHeight = true;
  const r = await applyDetails("1.t", "99", d);
  const inv = calls.find((c) => c.url.endsWith("/listings/123/inventory"))!;
  expect(inv.method).toBe("PUT");
  expect(inv.body.products).toEqual([{ sku: "KVK202255", property_values: [], offerings: [{ price: 42, quantity: 1, is_enabled: true, readiness_state_id: 33 }] }]);
  expect(r.filled).toEqual(["SKU", "Width", "Materials", "Primary colour"]);
  expect(r.problems[0]).toMatch(/^Height: Etsy said \(400\)/);
});
