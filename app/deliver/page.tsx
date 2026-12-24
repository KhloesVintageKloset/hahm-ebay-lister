"use client";

// HAHM 1.2 — Deliver: takes a listing the Khloe's Vintage Kloset Lister already
// wrote and carries it to eBay (prepared, not live) and Etsy (as a draft).
// No AI runs here, so nothing on this page costs anything.

import { useEffect, useMemo, useRef, useState } from "react";
import { apiPost } from "@/lib/api-client";
import { EbayConnect } from "../EbayConnect";
import { MultiSpecific } from "./MultiSpecific";
import { resizeImage } from "@/lib/resize";
import { chunkImagesForUpload } from "@/lib/uploadBatches";
import {
  ebayListingFrom,
  copyRows,
  ebayShippingFrom,
  etsySizeFrom,
  missingFields,
  num,
  PACKAGE_TYPES,
  packageTypeOf,
  packagingGaps,
  parsePackage,
  blankSpecifics,
  specificNote,
  specificRows,
  specificsForClaude,
  useCategoryNames as categoryNames,
  type DeliveryPackage,
} from "@/lib/deliver";
import type { ListingResult } from "@/lib/types";

interface Opt { id: string; name: string }
interface Tax { id: number; name: string; path: string }
interface Photo { mediaType: string; data: string; preview: string }
interface AspectRow { name: string; required: boolean; usage?: string; cardinality?: string; mode: string; values: string[] }

const box: React.CSSProperties = { border: "1px solid #ddd", borderRadius: 12, padding: 16, margin: "16px 0", background: "#fff" };
const btn: React.CSSProperties = { padding: "10px 16px", borderRadius: 10, border: 0, background: "#1d6b5f", color: "#fff", fontWeight: 700, cursor: "pointer", marginRight: 8 };
const btn2: React.CSSProperties = { ...btn, background: "#fff", color: "#1d6b5f", border: "2px solid #1d6b5f" };
const warn: React.CSSProperties = { background: "#fff7d6", border: "1px solid #e8c84a", borderRadius: 8, padding: 10, margin: "8px 0" };
const okc: React.CSSProperties = { background: "#e6f4ef", border: "1px solid #8cc7b3", borderRadius: 8, padding: 10, margin: "8px 0" };
const lab: React.CSSProperties = { display: "block", fontWeight: 600, margin: "10px 0 4px" };
const inp: React.CSSProperties = { width: "100%", padding: 8, borderRadius: 8, border: "1px solid #bbb", font: "inherit" };

async function post(path: string, body: unknown) {
  const r = await apiPost(path, body);
  let j: any = {};
  try { j = await r.json(); } catch { /* empty */ }
  return j;
}

export default function DeliverPage() {
  const [pasted, setPasted] = useState("");
  const [pkg, setPkg] = useState<DeliveryPackage | null>(null);
  const [err, setErr] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);

  // eBay state
  const [ebayOpts, setEbayOpts] = useState<{ fulfillment: Opt[]; payment: Opt[]; returns: Opt[]; locations: Opt[] } | null>(null);
  const [ebaySel, setEbaySel] = useState({ fulfillmentPolicyId: "", paymentPolicyId: "", returnPolicyId: "", locationKey: "" });
  const [listing, setListing] = useState<ListingResult | null>(null);
  const [prep, setPrep] = useState<any>(null);
  const [ebayMsg, setEbayMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [ebayBusy, setEbayBusy] = useState(false);
  const [startAt, setStartAt] = useState("");
  const [check, setCheck] = useState<{ fees: number; feesKnown: boolean; warnings: string[] } | null>(null);
  const [scheduled, setScheduled] = useState<{ listingId: string; startAt: string; fees: number } | null>(null);
  const uploaded = useRef<{ photos: Photo[]; urls: string[] } | null>(null);
  const [blanksOk, setBlanksOk] = useState(false);
  const [postal, setPostal] = useState("");

  // Etsy state
  const [etsyStatus, setEtsyStatus] = useState<{ configured: boolean; connected: boolean } | null>(null);
  const [etsyOpts, setEtsyOpts] = useState<{ shipping: Opt[]; returns: Opt[]; processing: Opt[]; taxonomy: Tax[] } | null>(null);
  const [etsySel, setEtsySel] = useState({ shippingProfileId: "", returnPolicyId: "", readinessStateId: "", taxonomyId: 0 });
  const [taxSearch, setTaxSearch] = useState("");
  const [etsyMsg, setEtsyMsg] = useState<{ ok: boolean; text: string; url?: string } | null>(null);
  const [etsyBusy, setEtsyBusy] = useState(false);
  const [copied, setCopied] = useState("");

  useEffect(() => {
    fetch("/api/etsy/status", { cache: "no-store" }).then((r) => r.json()).then(setEtsyStatus).catch(() => setEtsyStatus({ configured: false, connected: false }));
    const q = new URLSearchParams(window.location.search);
    const e = q.get("etsy");
    if (e === "connected") setEtsyMsg({ ok: true, text: "Etsy connected!" });
    else if (e) setEtsyMsg({ ok: false, text: q.get("msg") || "Etsy connection didn't finish." });
    if (e) window.history.replaceState({}, "", "/deliver");
    try {
      // The box opens empty. A listing is only brought back after the trip to
      // Etsy's sign-in page, once.
      window.localStorage.removeItem("hahm:lastPackage");
      const saved = window.sessionStorage.getItem("hahm:duringConnect");
      window.sessionStorage.removeItem("hahm:duringConnect");
      if (e && saved) setPasted(saved);
    } catch { /* private mode */ }
  }, []);

  const gaps = useMemo(() => (pkg ? packagingGaps(pkg) : []), [pkg]);
  const missing = useMemo(() => (pkg ? missingFields(pkg) : null), [pkg]);

  const load = () => {
    setErr(""); setPrep(null); setCheck(null); setScheduled(null); setBlanksOk(false); setEbayMsg(null); setEtsyMsg(null); setCopied("");
    try {
      const p = parsePackage(pasted);
      setPkg(p);
      setListing(ebayListingFrom(p));
    } catch (e) {
      setErr((e as Error).message); setPkg(null);
    }
  };

  const addPhotos = async (files: FileList | null) => {
    if (!files) return;
    const out: Photo[] = [];
    for (const f of Array.from(files).slice(0, 10)) {
      const r = await resizeImage(f);
      out.push({ mediaType: r.mediaType, data: r.uploadData, preview: r.previewUrl });
    }
    setPhotos((p) => [...p, ...out].slice(0, 10));
  };

  // ── eBay ──
  const loadEbayOptions = async () => {
    setEbayMsg(null);
    const j = await post("/api/ebay/options", {});
    if (!j.ok) return setEbayMsg({ ok: false, text: j.error || "Couldn't load your eBay policies." });
    setEbayOpts(j.options);
    const pick = (rows: Opt[], re: RegExp) => (rows.find((r) => re.test(r.name)) || rows[0])?.id || "";
    setEbaySel({
      fulfillmentPolicyId: pick(j.options.fulfillment, /canada calculated shipping policy$/i),
      paymentPolicyId: pick(j.options.payment, /.*/),
      returnPolicyId: pick(j.options.returns, /.*/),
      locationKey: pick(j.options.locations, /.*/),
    });
  };

  const saveShipFrom = async () => {
    setEbayBusy(true); setEbayMsg(null);
    const j = await post("/api/ebay/location", { postalCode: postal });
    if (j.ok) { setPostal(""); await loadEbayOptions(); setEbayMsg({ ok: true, text: "Saved. eBay now knows where you ship from." }); }
    else setEbayMsg({ ok: false, text: j.error || "eBay didn't save the location." });
    setEbayBusy(false);
  };

  const prepareEbay = async () => {
    if (!listing) return;
    setEbayBusy(true); setEbayMsg(null);
    const j = await post("/api/ebay/prepare", { listing, enrich: false });
    setEbayBusy(false);
    if (!j.ok) return setEbayMsg({ ok: false, text: j.error || "eBay couldn't prepare this listing." });
    setListing({ ...j.listing, item_specifics: categoryNames(j.preparation.aspects, j.listing.item_specifics) });
    setPrep(j.preparation); setBlanksOk(false);
    setEbayMsg(j.preparation.issues?.length ? { ok: false, text: "Fill in the missing item specifics below, then send it." } : { ok: true, text: `Category: ${j.preparation.categoryName}. Everything eBay requires is filled in. Now check the blank ones below.` });
  };

  const setSpecific = (name: string, value: string) =>
    setListing((l) => (l ? { ...l, item_specifics: { ...(l.item_specifics || {}), [name]: value } } : l));

  const rows = useMemo(() => (prep && listing ? specificRows(prep.aspects as AspectRow[], listing.item_specifics) : []), [prep, listing]);

  const blanks = useMemo(() => blankSpecifics(rows), [rows]);

  // Everything standing between this listing and the Send button, in page order.
  const ebayWaiting: string[] = [];
  if (!photos.length) ebayWaiting.push("add at least one photo");
  if (gaps.length) ebayWaiting.push("finish the Packaging section");
  if (!prep) ebayWaiting.push("click Check fields with eBay");
  else if (blanks.length && !blanksOk) ebayWaiting.push("fill in the blank specifics, or tick that they don't apply");
  if (prep && !listing?.ebay_condition) ebayWaiting.push("choose the condition");
  if (!ebayOpts) ebayWaiting.push("click Load my eBay policies");
  else if (!ebaySel.locationKey) ebayWaiting.push("save where you ship from");

  const missingAspects: AspectRow[] = useMemo(() => {
    if (!prep || !listing) return [];
    return (prep.aspects as AspectRow[]).filter((a) => a.required && !String(listing.item_specifics?.[a.name] || "").trim());
  }, [prep, listing]);

  // Two weeks out at 9 in the morning, in the format the date box uses.
  useEffect(() => {
    const d = new Date(Date.now() + 14 * 86400000);
    const two = (n: number) => String(n).padStart(2, "0");
    setStartAt(`${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T09:00`);
  }, []);
  // Any change means the last check no longer counts.
  useEffect(() => setCheck(null), [listing, photos, pkg, ebaySel, startAt]);

  const photoUrls = async (): Promise<string[]> => {
    if (uploaded.current?.photos === photos) return uploaded.current.urls;
    const urls: string[] = [];
    let start = 0;
    for (const batch of chunkImagesForUpload(photos.map((p) => ({ mediaType: p.mediaType, data: p.data })))) {
      const u = await post("/api/ebay/upload-photos", { sku: pkg!.sku, images: batch, startIndex: start });
      start += batch.length;
      if (!u.ok || !Array.isArray(u.urls)) throw new Error(u.error || "A photo didn't upload. Try again.");
      urls.push(...u.urls);
    }
    uploaded.current = { photos, urls };
    return urls;
  };

  const niceDate = (v: string) => new Date(v).toLocaleString("en-CA", { weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });

  const sendEbay = async (mode: "check" | "schedule") => {
    if (!pkg || !listing || !prep) return;
    if (missingAspects.length) return setEbayMsg({ ok: false, text: "Fill in: " + missingAspects.map((a) => a.name).join(", ") });
    if (mode === "schedule" && !window.confirm(`Schedule ${pkg.sku} on eBay for ${niceDate(startAt)}?\n\nIt goes live by itself then, unless you cancel it first. Make sure this item isn't already for sale on eBay.`)) return;
    setEbayBusy(true);
    try {
      setEbayMsg({ ok: true, text: "Uploading photos to eBay..." });
      const urls = await photoUrls();
      setEbayMsg({ ok: true, text: mode === "check" ? "eBay is checking it. Nothing is being posted..." : "Scheduling it on eBay..." });
      const j = await post("/api/ebay/listing", {
        mode,
        sku: pkg.sku,
        listing,
        imageUrls: urls,
        expectedPhotoCount: photos.length,
        review: { categoryId: prep.categoryId, expiresAt: prep.expiresAt, signature: prep.signature },
        shipping: { ...ebaySel, ...ebayShippingFrom(pkg) },
        parcel: { type: packageTypeOf(pkg), kg: Number(pkg.packageWeightKg), cm: (pkg.boxCm || []).map(Number) },
        startAt: new Date(startAt).toISOString(),
      });
      if (!j.ok) setEbayMsg({ ok: false, text: (j.problems || [j.error || "eBay didn't accept it."]).join(" ") });
      else if (mode === "check") { setCheck(j); setEbayMsg({ ok: true, text: "eBay says this listing is good. Nothing was posted." }); }
      else { setScheduled(j); setEbayMsg({ ok: true, text: `Scheduled on eBay! It is NOT live yet. It starts ${niceDate(j.startAt)}.` }); }
    } catch (e) {
      setEbayMsg({ ok: false, text: (e as Error).message });
    }
    setEbayBusy(false);
  };

  const cancelEbay = async () => {
    if (!scheduled || !window.confirm("Cancel this scheduled eBay listing?")) return;
    setEbayBusy(true);
    const j = await post("/api/ebay/listing", { mode: "cancel", listingId: scheduled.listingId });
    setEbayBusy(false);
    if (j.ok) { setScheduled(null); setEbayMsg({ ok: true, text: "Cancelled. It won't go live." }); }
    else setEbayMsg({ ok: false, text: "It's still scheduled. " + (j.problems || [j.error]).join(" ") + " You can cancel it on eBay instead, under your scheduled listings." });
  };

  // ── Etsy ──
  const connectEtsy = async () => {
    const j = await post("/api/etsy/connect", {});
    if (j.ok && j.url) {
      try { window.sessionStorage.setItem("hahm:duringConnect", pasted); } catch { /* ignore */ }
      window.location.href = j.url;
    }
    else setEtsyMsg({ ok: false, text: j.error || "Couldn't start the Etsy sign-in." });
  };

  const loadEtsyOptions = async () => {
    setEtsyMsg({ ok: true, text: "Loading your Etsy shop settings..." });
    const j = await post("/api/etsy/options", {});
    if (!j.ok) return setEtsyMsg({ ok: false, text: j.error || "Couldn't load your Etsy settings." });
    setEtsyOpts(j);
    setEtsyMsg(null);
    let guess: Tax | undefined;
    const words = String(pkg?.etsy?.category || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    let best = 0;
    for (const n of j.taxonomy as Tax[]) {
      const s = words.reduce((a, w) => a + (n.path.toLowerCase().includes(w) ? (n.name.toLowerCase().includes(w) ? 3 : 1) : 0), 0);
      if (s > best) { best = s; guess = n; }
    }
    setEtsySel({ shippingProfileId: j.shipping[0]?.id || "", returnPolicyId: j.returns[0]?.id || "", readinessStateId: j.processing[0]?.id || "", taxonomyId: guess?.id || 0 });
    if (guess) setTaxSearch(guess.path);
  };

  const taxMatches = useMemo(() => {
    if (!etsyOpts || taxSearch.length < 3) return [];
    const q = taxSearch.toLowerCase();
    return etsyOpts.taxonomy.filter((n) => n.path.toLowerCase().includes(q)).slice(0, 12);
  }, [etsyOpts, taxSearch]);

  const draftEtsy = async () => {
    if (!pkg?.etsy) return;
    const t = pkg.etsy;
    if (!etsySel.readinessStateId) return setEtsyMsg({ ok: false, text: "Your Etsy shop has no processing profile yet. Add one in Etsy Shop Manager under Settings, then tap Load my Etsy settings again." });
    if (!etsySel.taxonomyId) return setEtsyMsg({ ok: false, text: "Pick an Etsy category first." });
    setEtsyBusy(true); setEtsyMsg({ ok: true, text: "Creating the Etsy draft..." });
    const j = await post("/api/etsy/draft", {
      title: String(t.title || "").slice(0, 140),
      description: t.description,
      price: num(t.price),
      whenMade: t.whenMade || pkg.era,
      taxonomyId: etsySel.taxonomyId,
      shippingProfileId: etsySel.shippingProfileId,
      returnPolicyId: etsySel.returnPolicyId,
      readinessStateId: etsySel.readinessStateId,
      tags: t.tags,
      materials: String(t.materials || "").split(",").map((s) => s.trim()).filter(Boolean),
      ...etsySizeFrom(pkg),
    });
    if (!j.ok) { setEtsyBusy(false); return setEtsyMsg({ ok: false, text: j.error || "Etsy didn't accept the draft." }); }
    for (let i = 0; i < photos.length; i++) {
      setEtsyMsg({ ok: true, text: `Adding photo ${i + 1} of ${photos.length}...` });
      const u = await post("/api/etsy/image", { listingId: j.listingId, rank: i + 1, mediaType: photos[i].mediaType, data: photos[i].data });
      if (!u.ok) { setEtsyBusy(false); return setEtsyMsg({ ok: false, text: `Draft made, but photo ${i + 1} didn't upload: ${u.error}`, url: j.url }); }
    }
    setEtsyMsg({ ok: true, text: "Filling in the SKU, sizes and materials..." });
    const i = pkg.itemIn || {};
    const d = await post("/api/etsy/details", {
      listingId: j.listingId,
      sku: pkg.sku,
      price: num(t.price),
      readinessStateId: etsySel.readinessStateId,
      taxonomyId: etsySel.taxonomyId,
      heightIn: num(i.h) ?? undefined,
      widthIn: num(i.w) ?? undefined,
      depthIn: num(i.d) ?? undefined,
      materials: String(t.materials || "").split(",").map((s) => s.trim()).filter(Boolean),
      attributes: t.attributes,
    });
    setEtsyBusy(false);
    const notes = d.ok ? (d.problems as string[]) : [d.error || "The SKU and attributes didn't save."];
    const filled = d.ok && d.filled.length ? ` Filled in: ${d.filled.join(", ")}.` : "";
    setEtsyMsg({
      ok: notes.length === 0,
      text: `Etsy draft created! It is NOT live.${filled}${notes.length ? ` Please add these in Etsy yourself: ${notes.join("; ")}.` : ""} Open it in Etsy to review and publish.`,
      url: j.url,
    });
  };

  return (
    <main style={{ maxWidth: 860, margin: "0 auto", padding: 16, fontFamily: "system-ui, sans-serif" }}>
      <h1 style={{ marginBottom: 4 }}>HAHM 2.2: Send to eBay and Etsy</h1>
      <p style={{ marginTop: 0, color: "#555" }}>For Khloe&apos;s Vintage Kloset. Your Lister writes the listings; HAHM just delivers them. No AI, no cost. Nothing goes live until you say so.</p>

      <EbayConnect />

      <section style={box}>
        <h2>1. Paste your listing</h2>
        <p>In your Khloe&apos;s Vintage Kloset app, open the item&apos;s Lister and tap <b>Copy for HAHM</b>, then paste here.</p>
        <textarea style={{ ...inp, minHeight: 110 }} value={pasted} onChange={(e) => setPasted(e.target.value)} placeholder="Paste here" />
        <div style={{ marginTop: 8 }}><button style={btn} onClick={load}>Load listing</button></div>
        {err && <div style={warn}>{err}</div>}
        {pkg && (
          <div style={okc}>
            <b>{pkg.sku}</b>: {pkg.ebay?.title || pkg.title}
            {missing && (missing.ebay.length || missing.etsy.length) ? (
              <div style={{ marginTop: 6 }}>
                {missing.ebay.length > 0 && <div>eBay is missing: {missing.ebay.join(", ")}</div>}
                {missing.etsy.length > 0 && <div>Etsy is missing: {missing.etsy.join(", ")}</div>}
              </div>
            ) : <div>Nothing missing.</div>}
          </div>
        )}
      </section>

      {pkg && (
        <section style={box}>
          <h2>2. Add photos</h2>
          <p>Your best photo first. These go to both eBay and Etsy (up to 10).</p>
          <input type="file" accept="image/*" multiple onChange={(e) => void addPhotos(e.target.files)} />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
            {photos.map((p, i) => (
              <div key={i} style={{ position: "relative" }}>
                <img src={p.preview} alt={`Photo ${i + 1}`} style={{ width: 90, height: 90, objectFit: "cover", borderRadius: 8 }} />
                <button aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos((ps) => ps.filter((_, j) => j !== i))} style={{ position: "absolute", top: 2, right: 2, borderRadius: 99, border: 0 }}>×</button>
              </div>
            ))}
          </div>
        </section>
      )}

      {pkg && (
        <section style={box}>
          <h2>Packaging</h2>
          <label style={lab}>How will it be mailed?
            <select style={inp} value={packageTypeOf(pkg)} onChange={(e) => setPkg({ ...pkg, packageType: e.target.value })}>
              <option value="">Choose...</option>
              {PACKAGE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <label style={lab}>Packed weight (kg)<input style={inp} type="number" min="0" step="0.05" value={pkg.packageWeightKg ?? ""} onChange={(e) => setPkg({ ...pkg, packageWeightKg: e.target.value === "" ? null : Number(e.target.value) })} /></label>
          <div style={{ display: "flex", gap: 8 }}>
            {["Length", "Width", "Height"].map((name, i) => (
              <label key={name} style={{ ...lab, flex: 1 }}>{name} (cm)
                <input style={inp} type="number" min="0" value={pkg.boxCm?.[i] || ""} onChange={(e) => { const b = [0, 1, 2].map((j) => pkg.boxCm?.[j] || 0); b[i] = Number(e.target.value); setPkg({ ...pkg, boxCm: b }); }} />
              </label>
            ))}
          </div>
          {gaps.length > 0 ? <div style={warn}><b>Nothing can be sent yet.</b> Still needed: {gaps.join(", ")}.</div> : <div style={okc}>Packaging is all set.</div>}
        </section>
      )}

      {pkg && listing && (
        <section style={box}>
          <h2>3. eBay (scheduled)</h2>
          <div style={{ margin: "10px 0" }}>
            <button style={btn2} onClick={loadEbayOptions}>Load my eBay policies</button>
            <button style={btn2} onClick={prepareEbay} disabled={ebayBusy}>Check fields with eBay</button>
          </div>
          {!check && !scheduled && ebayMsg && <div style={ebayMsg.ok ? okc : warn}>{ebayMsg.text}</div>}
          <label style={lab}>Title ({listing.title.length}/80)<input style={inp} maxLength={80} value={listing.title} onChange={(e) => setListing({ ...listing, title: e.target.value })} /></label>
          <label style={lab}>Price (CAD)<input style={inp} value={String(listing.suggested_price ?? "")} onChange={(e) => setListing({ ...listing, suggested_price: e.target.value })} /></label>
          <p style={lab}>Description</p>
          <div style={{ border: "1px solid #bbb", borderRadius: 8, padding: "0 12px" }} dangerouslySetInnerHTML={{ __html: listing.description }} />
          {!prep && <p>Click <b>Check fields with eBay</b> above to see the category and every item specific here.</p>}
          {prep && (
            <>
              <p><b>Category:</b> {prep.categoryName}</p>
              <label style={lab}>Condition
                <select style={inp} value={listing.ebay_condition || ""} onChange={(e) => setListing({ ...listing, ebay_condition: e.target.value })}>
                  <option value="">Choose...</option>
                  {prep.conditions.map((c: any) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </label>
              <h3>Item specifics ({rows.filter((r) => r.value).length} of {rows.length} filled in)</h3>
              <p style={{ marginTop: 0 }}>This is every specific eBay offers for this category, blank ones too. Only fill in what is true for this item.</p>
              <button style={btn2} onClick={async () => {
                try { await navigator.clipboard.writeText(specificsForClaude(pkg.sku, prep.categoryName, rows)); setCopied("specifics"); } catch { setCopied(""); }
              }}>{copied === "specifics" ? "Copied" : "Copy this list for Claude"}</button>
              {rows.map((r, i) => (
                <div key={r.name}>
                  {r.group !== rows[i - 1]?.group && <h4 style={{ margin: "18px 0 0" }}>{r.group === "Extra" ? "Extra (not on eBay's list for this category)" : r.group}</h4>}
                  {r.multi ? (
                    <MultiSpecific row={r} id={`spec-${i}`} style={inp} onChange={(v) => setSpecific(r.name, v)} />
                  ) : <label style={lab}>{r.name}{specificNote(r.name)}
                    {r.pickOnly ? (
                      <select style={inp} value={r.value} onChange={(e) => setSpecific(r.name, e.target.value)}>
                        <option value="">Blank</option>
                        {r.value && !r.values.includes(r.value) && <option value={r.value}>{r.value}</option>}
                        {r.values.map((v) => <option key={v} value={v}>{v}</option>)}
                      </select>
                    ) : (
                      <>
                        <input style={inp} list={r.values.length ? `spec-${i}` : undefined} value={r.value} placeholder="Blank" onChange={(e) => setSpecific(r.name, e.target.value)} />
                        {r.values.length > 0 && <datalist id={`spec-${i}`}>{r.values.slice(0, 200).map((v) => <option key={v} value={v} />)}</datalist>}
                      </>
                    )}
                  </label>}
                </div>
              ))}
              {blanks.length > 0 && (
                <div style={warn}>
                  <b>Still blank ({blanks.length}):</b> {blanks.map((n) => n + specificNote(n)).join(", ")}
                  <label style={{ display: "block", marginTop: 8 }}>
                    <input type="checkbox" checked={blanksOk} onChange={(e) => setBlanksOk(e.target.checked)} /> I looked at every blank one, and they don&apos;t apply to this item.
                  </label>
                </div>
              )}
              {missingAspects.length > 0 && <div style={warn}>Still missing: {missingAspects.map((a) => a.name).join(", ")}</div>}
            </>
          )}
          {prep && (
            <details style={{ margin: "16px 0" }}>
              <summary style={{ cursor: "pointer", fontWeight: 700 }}>See how it will look on eBay</summary>
                <div style={{ border: "1px solid #bbb", borderRadius: 10, padding: 16, background: "#fff" }}>
                  {photos[0] && <img src={photos[0].preview} alt="First photo" style={{ maxWidth: "100%", maxHeight: 320, borderRadius: 8 }} />}
                  <h2 style={{ margin: "8px 0" }}>{listing.title}</h2>
                  <p style={{ fontSize: 22, fontWeight: 700, margin: "4px 0" }}>C ${Number(num(listing.suggested_price) ?? 0).toFixed(2)}</p>
                  <p>Condition: <b>{prep.conditions.find((c: any) => c.value === listing.ebay_condition)?.label || "Not chosen yet"}</b></p>
                  {listing.condition_notes && <p>Seller notes: {listing.condition_notes}</p>}
                  <h3>Item specifics</h3>
                  <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: "6px 20px" }}>
                    {rows.filter((r) => r.value).map((r) => <div key={r.name}><span style={{ color: "#666" }}>{r.name}:</span> {r.value.split(" | ").join(", ")}</div>)}
                  </div>
                  <h3>Item description from the seller</h3>
                  <div dangerouslySetInnerHTML={{ __html: listing.description }} />
                </div>
            </details>
          )}

          <h3>Your eBay policies</h3>
          {!ebayOpts && <p>Click <b>Load my eBay policies</b> at the top of this section to fill these in.</p>}
          {ebayOpts && (
            <div>
              {([["fulfillmentPolicyId", "Shipping policy", ebayOpts.fulfillment], ["paymentPolicyId", "Payment policy", ebayOpts.payment], ["returnPolicyId", "Return policy", ebayOpts.returns], ["locationKey", "Ships from", ebayOpts.locations]] as const).map(([k, label, rows]) => (
                <label key={k} style={lab}>{label}
                  <select style={inp} value={(ebaySel as any)[k]} onChange={(e) => setEbaySel((s) => ({ ...s, [k]: e.target.value }))}>
                    {rows.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                  </select>
                </label>
              ))}
              {ebayOpts.locations.length === 0 && (
                <div style={warn}>
                  <p style={{ marginTop: 0 }}><b>One-time setup:</b> eBay doesn&apos;t know where you ship from yet. Type your postal code, then save it. You only do this once.</p>
                  <label style={lab}>Your postal code<input style={inp} value={postal} onChange={(e) => setPostal(e.target.value)} placeholder="A1A 1A1" autoComplete="postal-code" /></label>
                  <button style={{ ...btn, marginTop: 8 }} onClick={saveShipFrom} disabled={ebayBusy || !postal.trim()}>Save where I ship from</button>
                </div>
              )}
            </div>
          )}

          <h3>Send it</h3>
          {ebayWaiting.length > 0 && <div style={warn}><b>Before you can send:</b> {ebayWaiting.join("; ")}.</div>}
          {!scheduled ? (
            <>
              <label style={lab}>When should it start? (up to 3 weeks from now)
                <input style={inp} type="datetime-local" value={startAt} onChange={(e) => setStartAt(e.target.value)} />
              </label>
              <p>Until then buyers can&apos;t see it, so you have time to look it over on eBay. On that date it goes live by itself, unless you cancel it.</p>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button style={btn} onClick={() => void sendEbay("check")} disabled={ebayBusy || ebayWaiting.length > 0}>1. Check it (posts nothing)</button>
                <button style={{ ...btn, opacity: check ? 1 : 0.5 }} onClick={() => void sendEbay("schedule")} disabled={ebayBusy || !check || ebayWaiting.length > 0}>2. Schedule it on eBay</button>
              </div>
              {check && (
                <div style={okc}>
                  <b>{check.feesKnown ? `eBay's fees to list this: C $${check.fees.toFixed(2)}` : "eBay didn't say what the listing fees are."}</b>
                  {check.warnings.length > 0 && <div>eBay&apos;s notes: {check.warnings.join(" ")}</div>}
                </div>
              )}
            </>
          ) : (
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center" }}>
              <a href="https://www.ebay.ca/sh/lst/scheduled" target="_blank" rel="noopener noreferrer">See my scheduled listings on eBay</a>
              <span>Listing {scheduled.listingId}</span>
              <button style={btn2} onClick={() => void cancelEbay()} disabled={ebayBusy}>Cancel this listing</button>
            </div>
          )}
          {ebayMsg && <div style={ebayMsg.ok ? okc : warn}>{ebayMsg.text}</div>}
        </section>
      )}

      {pkg?.etsy && (
        <section style={box}>
          <h2>4. Etsy (draft)</h2>
          <details>
            <summary style={{ cursor: "pointer", fontWeight: 700 }}>See the full Etsy listing</summary>
            <div style={{ border: "1px solid #bbb", borderRadius: 10, padding: 16, marginTop: 8 }}>
              <h3 style={{ marginTop: 0 }}>{pkg.etsy.title}</h3>
              <p><b>Category:</b> {pkg.etsy.category}<br /><b>When made:</b> {pkg.etsy.whenMade}<br /><b>Materials:</b> {pkg.etsy.materials}<br />
                {Object.entries(pkg.etsy.attributes || {}).map(([k, v]) => <span key={k}><b>{k}:</b> {Array.isArray(v) ? v.join(", ") : v}<br /></span>)}
                <b>Tags:</b> {(pkg.etsy.tags || []).join(", ")}</p>
              <div style={{ whiteSpace: "pre-wrap" }}>{pkg.etsy.description}</div>
            </div>
          </details>
          {etsyStatus && !etsyStatus.configured && <div style={warn}>Add ETSY_KEYSTRING and ETSY_SHARED_SECRET in Vercel, then redeploy.</div>}
          {etsyStatus?.configured && !etsyStatus.connected && <button style={btn} onClick={connectEtsy}>Connect my Etsy shop</button>}
          {etsyStatus?.connected && (
            <>
              <button style={btn2} onClick={loadEtsyOptions}>Load my Etsy settings</button>
              {etsyOpts && (
                <div>
                  <label style={lab}>Shipping profile
                    <select style={inp} value={etsySel.shippingProfileId} onChange={(e) => setEtsySel((s) => ({ ...s, shippingProfileId: e.target.value }))}>
                      {etsyOpts.shipping.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </label>
                  <label style={lab}>Return policy
                    <select style={inp} value={etsySel.returnPolicyId} onChange={(e) => setEtsySel((s) => ({ ...s, returnPolicyId: e.target.value }))}>
                      {etsyOpts.returns.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </label>
                  <label style={lab}>Processing time
                    <select style={inp} value={etsySel.readinessStateId} onChange={(e) => setEtsySel((s) => ({ ...s, readinessStateId: e.target.value }))}>
                      {etsyOpts.processing.length === 0 && <option value="">None found in your Etsy shop</option>}
                      {etsyOpts.processing.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                    </select>
                  </label>
                  <label style={lab}>Etsy category (type to search)
                    <input style={inp} value={taxSearch} onChange={(e) => { setTaxSearch(e.target.value); setEtsySel((s) => ({ ...s, taxonomyId: 0 })); }} />
                  </label>
                  {etsySel.taxonomyId === 0 && taxMatches.map((n) => (
                    <button key={n.id} style={{ display: "block", margin: "4px 0", textAlign: "left", background: "none", border: "1px solid #ccc", borderRadius: 6, padding: 6, width: "100%", cursor: "pointer" }} onClick={() => { setEtsySel((s) => ({ ...s, taxonomyId: n.id })); setTaxSearch(n.path); }}>{n.path}</button>
                  ))}
                  <p><b>Title:</b> {pkg.etsy.title}<br /><b>Price:</b> ${String(num(pkg.etsy.price) ?? "?")} CAD<br /><b>Tags:</b> {(pkg.etsy.tags || []).join(", ")}</p>
                  <button style={btn} onClick={draftEtsy} disabled={etsyBusy || gaps.length > 0}>Create Etsy draft</button>
                </div>
              )}
            </>
          )}
          {etsyMsg && <div style={etsyMsg.ok ? okc : warn}>{etsyMsg.text} {etsyMsg.url && <a href={etsyMsg.url} target="_blank" rel="noreferrer">Open the draft in Etsy</a>}</div>}
          {etsyStatus?.connected && (
            <div style={{ ...warn, marginTop: 12 }}>
              <h3 style={{ marginTop: 0 }}>Copy these into Etsy</h3>
              <p>In the draft, turn on <b>Domestic and global pricing</b>, then copy each price into its box. The last three are for customs, or for Etsy&apos;s tariff tool if you use it.</p>
              {copyRows(pkg).map((r) => (
                <div key={r.label} style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 12, margin: "8px 0" }}>
                  <span style={{ minWidth: 150 }}>{r.label}</span>
                  {r.copy ? (
                    <>
                      <b style={{ minWidth: 120 }}>{r.show}</b>
                      <button
                        style={btn2}
                        aria-label={`Copy ${r.label}`}
                        onClick={async () => {
                          try { await navigator.clipboard.writeText(r.copy); setCopied(r.label); } catch { setCopied(""); }
                        }}
                      >
                        {copied === r.label ? "Copied" : "Copy"}
                      </button>
                    </>
                  ) : (
                    <span>Not in your sheet yet. Ask Claude to fill it in.</span>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </main>
  );
}
