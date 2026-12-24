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
  // Box, Bubble Mailer, Cylindrical Mailer or Oversize, from the sheet.
  packageType?: string;
  itemIn?: { h?: number | null; w?: number | null; d?: number | null };
  boxCm?: number[] | null;
  // From the inventory sheet: HS Code, Country of Origin and the Duty estimate.
  hsCode?: string;
  originCountry?: string;
  dutyEstimate?: number | string;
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
    // What US buyers pay, with the seller's US duty and fees built in.
    usPrice?: number | string;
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

// "t2x1a1" -> "T2X 1A1"; anything that isn't a Canadian postal code -> null.
export function canadianPostalCode(v: unknown): string | null {
  const m = String(v ?? "").toUpperCase().replace(/[\s-]/g, "").match(/^([A-Z]\d[A-Z])(\d[A-Z]\d)$/);
  return m ? `${m[1]} ${m[2]}` : null;
}

// HAHM 1.6: the three prices to type into Etsy's Domestic and global pricing.
// Etsy's API takes only one price, so the seller pastes these in by hand.
export function etsyPrices(p: DeliveryPackage): { label: string; price: number | null }[] {
  const base = num(p.etsy?.price);
  return [
    { label: "Canada", price: base },
    { label: "United States", price: num(p.etsy?.usPrice) },
    { label: "Everywhere else", price: base },
  ];
}

// "7013.99.90.90" or "7013999090" -> "7013.99.9090", the way Zonos writes it.
export function hsCodeText(code: string | undefined): string {
  const raw = String(code || "").trim();
  const d = raw.replace(/\D/g, "");
  return d.length === 10 ? `${d.slice(0, 4)}.${d.slice(4, 6)}.${d.slice(6)}` : raw;
}

// Everything the seller copies out by hand after the draft is made.
export function copyRows(p: DeliveryPackage): { label: string; show: string; copy: string }[] {
  const money = (v: unknown) => { const n = num(v); return n ? { show: `$${n.toFixed(2)}`, copy: n.toFixed(2) } : { show: "", copy: "" }; };
  const text = (v: string) => ({ show: v, copy: v });
  return [
    ...etsyPrices(p).map((r) => ({ label: r.label, ...money(r.price) })),
    { label: "US duty and fees", ...money(p.dutyEstimate) },
    { label: "HS code", ...text(hsCodeText(p.hsCode)) },
    { label: "Country of origin", ...text(String(p.originCountry || "").trim()) },
  ];
}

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

// The Lister's section headings, so they stand out on eBay.
const HEADING = /^(Item Condition|Item Description|Condition|Description|Dimensions|Shipping (?:and|&amp;) Handling)(?=\n|$)/i;

// Plain text with blank lines → simple HTML paragraphs eBay displays well.
export function textToHtml(text: string): string {
  return String(text || "")
    .trim()
    .split(/\n\s*\n/)
    .map((p) => `<p>${esc(p.trim()).replace(HEADING, "<b>$1</b>").replace(/\n/g, "<br />")}</p>`)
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
  if (!packageTypeOf(p)) ebay.push("How it will be mailed");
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

// HAHM 1.9: every item specific eBay offers for the category, filled or blank,
// so nothing is hidden. Required first, then recommended, then the rest; any
// the Lister wrote that eBay doesn't list for this category go last.
export interface SpecificRow {
  name: string;
  value: string;
  group: "Required" | "Recommended" | "Optional" | "Extra";
  pickOnly: boolean;
  multi: boolean;
  values: string[];
}
export function specificRows(
  aspects: { name: string; required?: boolean; usage?: string; mode?: string; cardinality?: string; values?: string[] }[],
  specifics: Record<string, string> | undefined,
): SpecificRow[] {
  const have = specifics || {};
  const order = ["Required", "Recommended", "Optional", "Extra"];
  const rows: SpecificRow[] = aspects.map((a) => ({
    name: a.name,
    value: have[a.name] || "",
    group: a.required ? "Required" : a.usage === "RECOMMENDED" ? "Recommended" : "Optional",
    pickOnly: a.mode === "SELECTION_ONLY" && !!a.values?.length,
    multi: a.cardinality === "MULTI",
    values: a.values || [],
  }));
  const known = new Set(aspects.map((a) => a.name));
  for (const [name, value] of Object.entries(have))
    if (!known.has(name)) rows.push({ name, value, group: "Extra", pickOnly: false, multi: false, values: [] });
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => order.indexOf(a.r.group) - order.indexOf(b.r.group) || a.i - b.i)
    .map((x) => x.r);
}

// The same list as plain text, to paste into a chat so Claude can fill the gaps.
export function specificsForClaude(sku: string, category: string, rows: SpecificRow[]): string {
  const line = (r: SpecificRow) => {
    const picks = r.values.slice(0, 40).join(" | ");
    const more = r.values.length > 40 ? ` (first 40 of ${r.values.length})` : "";
    return `${r.name} [${r.group}${r.multi ? ", can have several" : ""}]: ${r.value || "BLANK"}${picks ? `  {${r.pickOnly ? "must pick one" : "suggestions"}: ${picks}${more}}` : ""}`;
  };
  return [`eBay item specifics for ${sku}`, `Category: ${category}`, "", ...rows.map(line)].join("\n");
}

// eBay names the same box differently by category and country. Fill every
// spelling this category uses, and drop the ones it doesn't.
const SAME_BOX = [["Color", "Colour"], ["Country of Origin", "Country/Region of Manufacture"], ["Item Length", "Item Depth"]];
export function useCategoryNames(
  aspects: { name: string }[],
  specifics: Record<string, string> | undefined,
): Record<string, string> {
  const out = { ...(specifics || {}) };
  const names = new Set(aspects.map((a) => a.name));
  for (const pair of SAME_BOX) {
    const value = pair.map((n) => out[n]).find(Boolean);
    const used = pair.filter((n) => names.has(n));
    if (!value || !used.length) continue;
    for (const n of pair) {
      if (used.includes(n)) out[n] = out[n] || value;
      else delete out[n];
    }
  }
  return out;
}

// HAHM 2.0: the specifics nobody has answered. Sending waits until each is
// filled in or the seller says the blank ones don't apply.
export const blankSpecifics = (rows: SpecificRow[]): string[] => rows.filter((r) => !r.value.trim()).map((r) => r.name);

// Boxes that take several values keep them as "Animals | Abstract".
export const MAX_VALUES = 5;
export const valueList = (v: string): string[] => v.split(" | ").map((x) => x.trim()).filter(Boolean);
export function addValue(current: string, add: string): string {
  const list = valueList(current);
  const v = add.replace(/\|/g, " ").trim();
  if (!v || list.length >= MAX_VALUES || list.some((x) => x.toLowerCase() === v.toLowerCase())) return current;
  return [...list, v].join(" | ");
}
export const removeValue = (current: string, drop: string): string => valueList(current).filter((x) => x !== drop).join(" | ");

// How it gets mailed: the same choices as the sheet's Package Type column.
export const PACKAGE_TYPES = ["Box", "Bubble Mailer", "Cylindrical Mailer", "Oversize"];
export function packageTypeOf(p: DeliveryPackage): string {
  const t = String(p.packageType || "").trim().toLowerCase();
  return PACKAGE_TYPES.find((x) => x.toLowerCase() === t) || "";
}
// What is still unanswered about the parcel. Nothing is sent until it's empty.
export function packagingGaps(p: DeliveryPackage): string[] {
  const out: string[] = [];
  if (!packageTypeOf(p)) out.push("how it will be mailed");
  if (!num(p.packageWeightKg)) out.push("packed weight");
  const b = p.boxCm || [];
  if (b.length !== 3 || b.some((v) => !num(v))) out.push("packed size");
  return out;
}

// eBay names that are easy to misread.
export const specificNote = (name: string): string =>
  name === "Packaging" ? " (the item's own original box or wrapping, not your shipping box)" : "";
