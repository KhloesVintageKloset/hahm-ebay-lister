import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/ebay/location/route";
import { canadianPostalCode } from "@/lib/deliver";
import { EBAY_COOKIE, sealConnection, connectionFromToken } from "@/lib/ebay/session";

const calls: { url: string; init: any }[] = [];
let reply = () => new Response(null, { status: 204 });
beforeEach(() => {
  calls.length = 0;
  reply = () => new Response(null, { status: 204 });
  vi.stubEnv("APP_SECRET", "code");
  vi.stubEnv("SESSION_SECRET", "s".repeat(40));
  vi.stubEnv("EBAY_CLIENT_ID", "a");
  vi.stubEnv("EBAY_CLIENT_SECRET", "b");
  vi.stubEnv("EBAY_RU_NAME", "c");
  vi.stubGlobal("fetch", vi.fn(async (url: any, init: any) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("/oauth2/token"))
      return new Response(JSON.stringify({ access_token: "t", expires_in: 7200 }), { status: 200 });
    return reply();
  }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

async function send(postalCode: string, connected = true) {
  const headers: Record<string, string> = { "content-type": "application/json", "x-app-secret": "code" };
  if (connected) headers.cookie = `${EBAY_COOKIE}=${await sealConnection(connectionFromToken("r" + Math.random(), 1000))}`;
  return POST(new NextRequest("https://hahm.test/api/ebay/location", { method: "POST", headers, body: JSON.stringify({ postalCode }) }));
}

it("tidies Canadian postal codes and rejects anything else", () => {
  expect(canadianPostalCode(" t2x1a1 ")).toBe("T2X 1A1");
  expect(canadianPostalCode("90210")).toBeNull();
  expect(canadianPostalCode(undefined)).toBeNull();
});

it("creates one enabled Canadian location on eBay", async () => {
  const r = await send("t2x1a1");
  expect(await r.json()).toEqual({ ok: true });
  const c = calls.find((x) => x.url.includes("/location/"))!;
  expect(c.url).toMatch(/\/location\/KVK-SHIPS-FROM$/);
  expect(c.init.method).toBe("POST");
  const b = JSON.parse(c.init.body);
  expect(b.location.address).toEqual({ postalCode: "T2X 1A1", country: "CA" });
  expect(b.merchantLocationStatus).toBe("ENABLED");
});

it("sends nothing for a bad code or when eBay isn't connected", async () => {
  expect((await send("90210")).status).toBe(400);
  expect((await send("T2X 1A1", false)).status).toBe(401);
  expect(calls).toHaveLength(0);
});

it("shows eBay's own reason when it refuses", async () => {
  reply = () => new Response(JSON.stringify({ errors: [{ errorId: 25802, message: "Bad address" }] }), { status: 400 });
  const j = await (await send("T2X 1A1")).json();
  expect(j.error).toContain("25802");
  expect(j.error).toContain("Bad address");
});
