// HAHM 2.2: creates listings with eBay's Listing API (GraphQL), which replaced
// the unpublished "offers" HAHM used before. It can check a listing without
// posting it, schedule it, and end it.
// Format: github.com/eBay/listing-management-php-sdk (specs/eBay_Graph.graphqls)
import { createHash, randomBytes } from "crypto";
import { z } from "zod";
import { boundedFetch } from "@/lib/network";
import { PACKAGE_TYPES } from "@/lib/deliver";
import { EBAY_CURRENCY, EBAY_GRAPHQL_URL, EBAY_INV_BASE, EBAY_MARKETPLACE_ID } from "./config";
import { checkedListing, CONDITION_ID_ENUM, type PublishInput } from "./publish";

const DAY = 24 * 60 * 60 * 1000;
export const MAX_SCHEDULE_DAYS = 21; // eBay's limit

export const parcelSchema = z.object({
  type: z.enum(PACKAGE_TYPES as [string, ...string[]]),
  kg: z.number().finite().positive().max(68),
  cm: z.array(z.number().finite().positive().max(300)).length(3),
});
export type Parcel = z.infer<typeof parcelSchema>;

export function checkedStart(v: unknown, now = Date.now()): string {
  const t = Date.parse(String(v ?? ""));
  if (!Number.isFinite(t)) throw new Error("Pick the date and time the listing should start.");
  if (t < now + 60 * 60 * 1000) throw new Error("Pick a start time at least one hour from now, so there's time to look it over.");
  if (t > now + MAX_SCHEDULE_DAYS * DAY) throw new Error("eBay only lets you schedule up to 3 weeks ahead. Pick an earlier date.");
  return new Date(t).toISOString();
}

interface Checked {
  sku: string;
  listing: { title: string; description: string; condition_notes?: string };
  shipping: { fulfillmentPolicyId: string; paymentPolicyId: string; returnPolicyId: string };
  catId: string;
  price: number;
  photoUrls: string[];
  aspects: Record<string, string[]>;
  condition: string;
  accepted: Iterable<number | string>;
}

export function buildCreateInput(c: Checked, parcel: Parcel, postalCode: string, startAt: string) {
  const conditionId = [...c.accepted].find((id) => CONDITION_ID_ENUM[Number(id)] === c.condition);
  if (conditionId === undefined) throw new Error("Select a condition supported by this category.");
  const grams = Math.round(parcel.kg * 1000);
  const [length, width, height] = parcel.cm;
  return {
    marketplace: EBAY_MARKETPLACE_ID,
    sku: c.sku,
    product: {
      title: c.listing.title,
      description: c.listing.description,
      aspects: Object.entries(c.aspects).map(([name, values]) => ({ name, values })),
      categories: { primaryCategoryId: c.catId },
      imageUrls: c.photoUrls,
      itemCondition: {
        conditionId: String(conditionId),
        ...(c.listing.condition_notes ? { conditionDescription: c.listing.condition_notes.slice(0, 1000) } : {}),
      },
    },
    listingItems: {
      items: [{ itemTerms: { availability: { quantityAvailable: 1 }, pricingTerms: { fixedPrice: c.price.toFixed(2) } } }],
    },
    listingTerms: {
      listingFormat: "FIXED_PRICE",
      lifecycleTerms: { listingDurationInDays: "GTC", scheduledToStartAt: startAt },
      itemLocation: { country: "CA", postalCode },
      paymentTerms: { businessPolicyId: c.shipping.paymentPolicyId },
      returnTerms: { businessPolicyId: c.shipping.returnPolicyId },
      fulfillmentTerms: {
        packageSpecifications: {
          measurementSystem: "METRIC",
          packageType: "PACKAGE_THICK_ENVELOPE", // eBay's ordinary parcel
          irregularPackage: parcel.type === "Cylindrical Mailer",
          packageWeight: { majorUnit: Math.floor(grams / 1000), minorUnit: grams % 1000 },
          packageDimensions: { length, width, height },
        },
        shippingTerms: { businessPolicy: { businessPolicyId: c.shipping.fulfillmentPolicyId } },
      },
    },
  };
}

const DETAILS = `listing { listingId listingTerms { lifecycleTerms { startAt } } }
      listingFees { listingFeeType feeAmount { value currency } promotionalDiscount { value currency } }
      warnings { warningCode warningMessage }`;
const CREATE = `mutation CreateListing($input: CreateListingInput!) {
  createListing(input: $input) {
    __typename
    ... on CreateListingSuccess { ${DETAILS} }
    ... on CreateListingValidationSuccess { ${DETAILS} }
    ... on CreateListingValidationError { errorCode errorMessage violations { violationCode violationDescription inputPath } }
  }
}`;
const END = `mutation EndListing($input: EndListingInput!) {
  endListing(input: $input) {
    __typename
    ... on EndListingSuccess { listing { listingId } }
    ... on EndListingValidationError { errorCode errorMessage violations { violationCode violationDescription inputPath } }
  }
}`;

async function graphql(token: string, query: string, input: unknown): Promise<any> {
  const r = await boundedFetch(EBAY_GRAPHQL_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
      "X-EBAY-C-MARKETPLACE-ID": EBAY_MARKETPLACE_ID,
    },
    body: JSON.stringify({ query, variables: { input } }),
  });
  const j = await r.json().catch(() => null);
  if (j?.errors?.length)
    throw new Error("eBay said: " + j.errors.map((e: any) => [e.message, e.extensions?.remedy].filter(Boolean).join(" ")).join("; ").slice(0, 900));
  if (r.status === 401 || r.status === 403)
    throw new Error("eBay didn't give HAHM permission for this. Reconnect eBay, then try again.");
  if (!r.ok || !j?.data) throw new Error(`eBay didn't answer properly (HTTP ${r.status}). Try again in a few minutes.`);
  return j.data;
}

function problems(o: any): string[] {
  const list = (o?.violations ?? []).map((v: any) =>
    v.violationCode === "LSTNG_SKU_IN_USE"
      ? "This SKU is already on one of your eBay listings, so eBay won't make a second one."
      : String(v.violationDescription || v.violationCode));
  return list.length ? list : [String(o?.errorMessage || o?.errorCode || "eBay didn't accept it, and didn't say why.")];
}

// What eBay will charge now, after its promotional discount.
export function feeTotal(fees: any[] | undefined): number {
  const n = (v: any) => Number(v?.value) || 0;
  return Math.round((fees ?? []).reduce((a, f) => a + Math.max(0, n(f.feeAmount) - n(f.promotionalDiscount)), 0) * 100) / 100;
}

export interface ListingOutcome {
  ok: boolean;
  problems: string[];
  warnings: string[];
  feesKnown: boolean;
  fees: number;
  currency: string;
  listingId?: string;
  startAt?: string;
}

export interface ScheduleInput extends PublishInput {
  parcel: unknown;
  startAt: unknown;
  mode: "check" | "schedule";
}

export async function createEbayListing(token: string, body: ScheduleInput): Promise<ListingOutcome> {
  const parcel = parcelSchema.parse(body.parcel);
  const startAt = checkedStart(body.startAt);
  const checked = await checkedListing(token, body);
  const loc = await boundedFetch(`${EBAY_INV_BASE}/location/${encodeURIComponent(checked.shipping.locationKey)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  const postalCode = (await loc.json().catch(() => null))?.location?.address?.postalCode;
  if (!loc.ok || !postalCode) throw new Error("Couldn't read where you ship from. Click Load my eBay policies and try again.");

  const input = buildCreateInput(checked as unknown as Checked, parcel, postalCode, startAt);
  const post = body.mode === "schedule";
  // The same listing always gets the same key, so a retry can't post it twice.
  const idempotencyKey = post
    ? createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 32)
    : randomBytes(16).toString("hex");
  const data = await graphql(token, CREATE, {
    ...input,
    idempotencyKey,
    options: { operationMode: post ? "EXECUTE" : "VALIDATE" },
  });
  const o = data.createListing;
  const base = { warnings: (o?.warnings ?? []).map((w: any) => String(w.warningMessage || w.warningCode)), feesKnown: Array.isArray(o?.listingFees), fees: feeTotal(o?.listingFees), currency: EBAY_CURRENCY };
  if (o?.__typename !== (post ? "CreateListingSuccess" : "CreateListingValidationSuccess"))
    return { ok: false, problems: problems(o), ...base };
  if (!post) return { ok: true, problems: [], ...base };
  const listingId = o.listing?.listingId ? String(o.listing.listingId) : undefined;
  if (!listingId) throw new Error("eBay accepted it but didn't send back a listing number. Look in your eBay scheduled listings before trying again.");
  return { ok: true, problems: [], ...base, listingId, startAt: o.listing?.listingTerms?.lifecycleTerms?.startAt || startAt };
}

export async function cancelEbayListing(token: string, listingId: unknown): Promise<{ ok: boolean; problems: string[] }> {
  const id = z.string().regex(/^\d{6,20}$/).parse(listingId);
  const o = (await graphql(token, END, { endListingReason: "NOT_AVAILABLE", listingIdentifier: { listingId: id } })).endListing;
  return o?.__typename === "EndListingSuccess" ? { ok: true, problems: [] } : { ok: false, problems: problems(o) };
}
