import { describe, expect, it } from "vitest";
import { conditionGrade, copyRows, ebayListingFrom, etsyPrices, ebayShippingFrom, etsySizeFrom, missingFields, parsePackage, parseSpecifics } from "@/lib/deliver";
import { cleanTags, whenMadeFrom } from "@/lib/etsy/client";

const pkg = {
  hahm: 1,
  sku: "KVK202669",
  era: "1999 (1990s)",
  packageWeightKg: 1,
  actualWeightKg: 0.136,
  itemIn: { h: 9.5, w: 7.5, d: 3 },
  boxCm: [35, 30, 18],
  ebay: { title: "Vintage 1999 Ty Beanie Baby Spangle Bear", category: "Toys & Hobbies > Beanbag Plush", itemSpecifics: "Brand: Ty\nCharacter: Spangle", condition: "Pre-owned excellent", price: "24.99", origin: "China", description: "Line one\n\nLine two" },
  etsy: { eligible: true, title: "Spangle Bear", whenMade: "1990s (1990-1999)", tags: ["beanie baby"], price: 29, description: "x" },
};

describe("HAHM 1.2 delivery mapping", () => {
  it("parses a package and maps eBay fields", () => {
    const p = parsePackage(JSON.stringify(pkg));
    const l = ebayListingFrom(p);
    expect(l.title).toBe(pkg.ebay.title);
    expect(l.suggested_price).toBe(24.99);
    expect(l.item_specifics).toMatchObject({ Brand: "Ty", Character: "Spangle", "Country/Region of Manufacture": "China" });
    expect(l.description).toBe("<p>Line one</p>\n<p>Line two</p>");
    expect(l.condition).toBe("EXCELLENT");
  });
  it("converts kg and cm to eBay's ounces and inches", () => {
    const s = ebayShippingFrom(pkg as any);
    expect(s.weightOz).toBeCloseTo(35.3, 1);
    expect(s.lengthIn).toBeCloseTo(13.8, 1);
  });
  it("gives Etsy the item's own size in cm", () => {
    expect(etsySizeFrom(pkg as any)).toEqual({ weightKg: 1, lengthCm: 25, widthCm: 20, heightCm: 8 });
  });
  it("flags nothing missing for a complete package", () => {
    expect(missingFields(pkg as any)).toEqual({ ebay: [], etsy: [] });
  });
  it("rejects text that isn't a package", () => {
    expect(() => parsePackage("hello")).toThrow();
  });
  it("reads specifics and grades conditions", () => {
    expect(parseSpecifics("Brand: N/A\nMaterial: Glass")).toEqual({ Material: "Glass" });
    expect(conditionGrade("Good, small chip")).toBe("FAIR");
  });
  it("maps when-made and tags for Etsy", () => {
    expect(whenMadeFrom("1990s (1990-1999)")).toBe("1990s");
    expect(whenMadeFrom("1890s")).toBe("1800s");
    expect(whenMadeFrom("2003")).toBe("2000_2006");
    expect(cleanTags(["Beanie Baby", "beanie baby", "a very very long tag that is too long"])).toEqual(["Beanie Baby"]);
  });
  it("lists the three Etsy prices, with the US one only when it is known", () => {
    const withUs = { ...pkg, etsy: { ...pkg.etsy, price: 42, usPrice: 52 } } as any;
    expect(etsyPrices(withUs).map((r) => r.price)).toEqual([42, 52, 42]);
    expect(etsyPrices(pkg as any).map((r) => r.price)).toEqual([29, null, 29]);
  });
  it("lists what to copy into Etsy, and leaves unknowns blank", () => {
    const full = { ...pkg, hsCode: "7013.99.90.90", originCountry: "Italy", dutyEstimate: 7.61, etsy: { ...pkg.etsy, price: 42, usPrice: 52 } } as any;
    expect(copyRows(full).map((r) => r.copy)).toEqual(["42.00", "52.00", "42.00", "7.61", "7013.99.9090", "Italy"]);
    expect(copyRows(pkg as any).map((r) => r.copy)).toEqual(["29.00", "", "29.00", "", "", ""]);
  });
});
