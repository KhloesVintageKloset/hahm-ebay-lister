// HAHM 1.2 — the "delivery package" the Khloe's Vintage Kloset Lister copies
// for HAHM, and how it maps onto eBay and Etsy. No AI is used anywhere here:
// the Lister already wrote everything; HAHM only carries it to the sites.

import type { ListingResult } from "./types";

export interface DeliveryPackage {
  hahm: number;
  sku: string;
  title?: string;
  era?: string;
  style?: string;
  keywords?: string;
  conditionNotes?: string;
  condition?: string;
  actualWeightKg?: number | null;
  packageWeightKg?: number | null;
  itemIn?: { h?: number | null; w?: number | null; d?: number | null };
  boxCm?: number[] | null;
  ebay?: {
    title?: string;
    category?: string;
    itemSpecifics?: string;
    condition?: string;
    price?: number | string;
    origin?: string;
    description?: string;
  };
  etsy?: {
    eligible?: boolean;
    title?: string;
    category?: string;
    whenMade?: string;
    tags?: string[];
    materials?: string;
    // Etsy attribute boxes by name, e.g. { "Primary color": "Green" }.
    attributes?: Record<string, string | string[]>;
    price?: number | string;
    description?: string;
  };
}

export function parsePackage(text: string): DeliveryPackage {
  let raw: any;
  try {
    raw = JSON.parse(text.trim());
  } catch {
    throw new Error("That doesn't look like a HAHM package. In your Lister, tap \"Copy for HAHM\" and paste again.");
  }
  if (!raw || typeof raw !== "object" || !raw.sku || (!raw.ebay && !raw.etsy))
    throw new Error("The package is missing its SKU or listings. Copy it from the Lister again.");
  return raw as DeliveryPackage;
}

export const num = (v: unknown): number | null => {
  const n = parseFloat(String(v ?? "").replace(/[^0-9.]/g, ""));
  return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

// "Brand: Ty\nMaterial: Plush" → { Brand: "Ty", Material: "Plush" }
export function parseSpecifics(text: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of String(text || "").split(/\n|;(?=\s*[A-Z][^:]{1,40}:)/)) {
    const m = line.match(/^\s*([^:]{1,65}):\s*(.+?)\s*$/);
    if (m && m[2] && !/^(n\/?a|unknown|none)$/i.test(m[2])) out[m[1].trim()] = m[2].trim();
  }
  return out;
}

// The Lister's own condition words → HAHM's condition grades.
export function conditionGrade(text: string | undefined): ListingResult["condition"] {
  const t = String(text || "").toLowerCase();
  if (/new with tag|nwt/.test(t)) return "NEW_WITH_TAGS";
  if (/new without tag|new no tag|nwot|new \(other\)|new other/.test(t)) return "NEW_NO_TAGS";
  if (/fair|acceptable|wear|chip|crack|flaw/.test(t)) return "FAIR";
  if (/very good/.test(t)) return "VERY_GOOD";
  if (/good/.test(t) && !/excellent|mint|like new/.test(t)) return "GOOD";
  return "EXCELLENT";
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Plain text with blank lines → simple HTML paragraphs eBay displays well.
export function textToHtml(text: string): string {
  return String(text || "")
    .trim()
    .split(/\n\s*\n/)
    .map((p) => `<p>${esc(p.trim()).replace(/\n/g, "<br />")}</p>`)
    .join("\n");
}

export function ebayListingFrom(p: DeliveryPackage): ListingResult {
  const e = p.ebay || {};
  const specifics = parseSpecifics(e.itemSpecifics);
  if (e.origin && !specifics["Country/Region of Manufacture"])
    specifics["Country/Region of Manufacture"] = e.origin;
  if (p.era && !specifics["Era"]) specifics["Era"] = p.era;
  if (p.style && !specifics["Style"]) specifics["Style"] = p.style.split(",")[0].trim();
  const price = num(e.price);
  return {
    title: String(e.title || p.title || "").slice(0, 80),
    description: textToHtml(e.description || ""),
    category_hint: e.category || "",
    condition: conditionGrade(e.condition || p.condition || p.conditionNotes),
    condition_notes: String(p.conditionNotes || "").slice(0, 1000),
    suggested_price: price ?? undefined,
    era: p.era,
    style: p.style,
    item_specifics: specifics,
    seo_keywords: String(p.keywords || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 10),
  };
}

// eBay wants ounces and inches.
export function ebayShippingFrom(p: DeliveryPackage): { weightOz?: number; lengthIn?: number; widthIn?: number; heightIn?: number } {
  const out: { weightOz?: number; lengthIn?: number; widthIn?: number; heightIn?: number } = {};
  const kg = num(p.packageWeightKg);
  if (kg) out.weightOz = Math.round(kg * 35.274 * 10) / 10;
  const b = (p.boxCm || []).map((v) => num(v)).filter((v): v is number => v != null);
  if (b.length === 3) {
    const [l, w, h] = b.map((cm) => Math.ceil((cm / 2.54) * 10) / 10);
    Object.assign(out, { lengthIn: l, widthIn: w, heightIn: h });
  }
  return out;
}

// Etsy wants the item's own size (unboxed) and weight; HAHM sends cm and kg.
export function etsySizeFrom(p: DeliveryPackage): { weightKg?: number; lengthCm?: number; widthCm?: number; heightCm?: number } {
  const out: { weightKg?: number; lengthCm?: number; widthCm?: number; heightCm?: number } = {};
  const kg = num(p.packageWeightKg) ?? num(p.actualWeightKg);
  if (kg) out.weightKg = kg;
  const i = p.itemIn || {};
  const dims = [num(i.h), num(i.w), num(i.d)];
  if (dims.every((v) => v != null)) {
    const [h, w, d] = dims.map((v) => Math.ceil((v as number) * 2.54));
    Object.assign(out, { lengthCm: h, widthCm: w, heightCm: d });
  }
  return out;
}

// Required fields missing before anything is sent, so the seller sees gaps first.
export function missingFields(p: DeliveryPackage): { ebay: string[]; etsy: string[] } {
  const e = p.ebay || {},
    t = p.etsy || {};
  const ebay: string[] = [];
  if (!e.title) ebay.push("Title");
  if (!e.description) ebay.push("Description");
  if (!num(e.price)) ebay.push("Price");
  if (!e.category) ebay.push("Category");
  if (!num(p.packageWeightKg)) ebay.push("Package weight");
  if (!(p.boxCm || []).length) ebay.push("Box size");
  const etsy: string[] = [];
  if (t.eligible === false) etsy.push("Not eligible for Etsy (under 20 years old)");
  if (!t.title) etsy.push("Title");
  if (!t.description) etsy.push("Description");
  if (!num(t.price)) etsy.push("Price");
  if (!(t.tags || []).length) etsy.push("Tags");
  if (!t.whenMade) etsy.push("When made");
  if (!num(p.packageWeightKg) && !num(p.actualWeightKg)) etsy.push("Weight");
  return { ebay, etsy };
}
