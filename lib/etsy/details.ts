// HAHM 1.5: the parts of an Etsy listing that createDraftListing can't take:
// the SKU (lives in the inventory) and the category's own attribute boxes
// (Height, Width, Depth, Materials, colours and so on).

import { etsyError, etsyRequest } from "./client";

export interface EtsyDetails {
  listingId: string;
  sku: string;
  price: number;
  readinessStateId: string;
  taxonomyId: number;
  heightIn?: number;
  widthIn?: number;
  depthIn?: number;
  materials?: string[];
  attributes?: Record<string, string | string[]>;
}

interface Property {
  property_id: number;
  name?: string;
  display_name?: string;
  scales?: { scale_id: number; display_name?: string; description?: string }[];
  supports_attributes?: boolean;
  is_multivalued?: boolean;
  max_values_allowed?: number | null;
  possible_values?: { value_id: number | null; name?: string; scale_id?: number | null }[];
}

export interface AttributeWrite {
  label: string;
  propertyId: number;
  body: { value_ids: number[]; values: string[]; scale_id?: number };
}

const norm = (s: unknown) =>
  String(s ?? "").toLowerCase().replace(/colour/g, "color").replace(/[^a-z0-9]+/g, " ").trim().replace(/s$/, "");
const isInches = (s: { display_name?: string; description?: string }) =>
  /\binch(es)?\b/i.test(`${s.display_name || ""} ${s.description || ""}`);

// Works out which attribute boxes can be filled, and names the ones that can't.
export function planAttributes(props: Property[], d: EtsyDetails): { writes: AttributeWrite[]; skipped: string[] } {
  const writes: AttributeWrite[] = [];
  const skipped: string[] = [];
  const usable = (props || []).filter((p) => p?.property_id && p.supports_attributes !== false);
  const find = (label: string) => usable.find((p) => norm(p.display_name) === norm(label) || norm(p.name) === norm(label));

  for (const [label, value] of [["Height", d.heightIn], ["Width", d.widthIn], ["Depth", d.depthIn]] as const) {
    if (!value) continue;
    const p = find(label);
    const scale = p?.scales?.find(isInches);
    if (p && scale) writes.push({ label, propertyId: p.property_id, body: { value_ids: [], values: [String(value)], scale_id: scale.scale_id } });
    else skipped.push(label);
  }

  const wanted: [string, string[]][] = Object.entries(d.attributes || {}).map(([k, v]) => [k, Array.isArray(v) ? v : [v]]);
  if (d.materials?.length && !wanted.some(([k]) => norm(k) === "material")) wanted.unshift(["Materials", d.materials]);
  for (const [label, list] of wanted) {
    const p = find(label);
    const values = list.map((v) => String(v).trim()).filter(Boolean);
    if (!values.length) continue;
    const hits = values
      .map((v) => p?.possible_values?.find((x) => x.value_id && norm(x.name) === norm(v)))
      .filter((x): x is { value_id: number; name: string } => Boolean(x));
    const max = p?.is_multivalued ? p.max_values_allowed || hits.length : 1;
    const use = [...new Map(hits.map((h) => [h.value_id, h])).values()].slice(0, max);
    if (p && use.length)
      writes.push({ label, propertyId: p.property_id, body: { value_ids: use.map((h) => h.value_id), values: use.map((h) => h.name) } });
    if (!p) skipped.push(label);
    else {
      const missed = values.filter((v) => !use.some((h) => norm(h.name) === norm(v)));
      if (missed.length) skipped.push(`${label} (${missed.join(", ")})`);
    }
  }
  return { writes, skipped };
}

// Fills everything it can. One box failing never stops the others.
export async function applyDetails(token: string, shopId: string, d: EtsyDetails): Promise<{ filled: string[]; problems: string[] }> {
  const filled: string[] = [];
  const problems: string[] = [];
  const inv = await etsyRequest(token, "PUT", `/application/listings/${d.listingId}/inventory`, {
    json: {
      products: [
        {
          sku: d.sku,
          property_values: [],
          offerings: [{ price: Math.round(d.price * 100) / 100, quantity: 1, is_enabled: true, readiness_state_id: Number(d.readinessStateId) }],
        },
      ],
      price_on_property: [],
      quantity_on_property: [],
      sku_on_property: [],
      readiness_state_on_property: [],
    },
  });
  if (inv.ok) filled.push("SKU");
  else problems.push(`SKU: ${etsyError(inv)}`);

  const props = await etsyRequest(token, "GET", `/application/seller-taxonomy/nodes/${d.taxonomyId}/properties`);
  if (!props.ok) {
    problems.push(`Attributes: ${etsyError(props)}`);
    return { filled, problems };
  }
  const plan = planAttributes(props.json?.results ?? [], d);
  for (const w of plan.writes) {
    const r = await etsyRequest(token, "PUT", `/application/shops/${shopId}/listings/${d.listingId}/properties/${w.propertyId}`, { json: w.body });
    if (r.ok) filled.push(w.label);
    else problems.push(`${w.label}: ${etsyError(r)}`);
  }
  for (const s of plan.skipped) problems.push(`${s}: this Etsy category has no matching choice`);
  return { filled, problems };
}
