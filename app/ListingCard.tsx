"use client";

import { DraftControls } from "./DraftControls";
import { draftIssues } from "@/lib/client-review";
import { useEffect, useMemo, useState } from "react";
import { SIZE_REQUIRED_CATEGORIES } from "@/lib/categories";
import {
  ERA_QUICK_FILL_OPTIONS,
  type ItemDimensions,
  type ItemGroup,
  type ListingResult,
  type PackageDimensions,
  type ParsedSourcerString,
  type Photo,
} from "@/lib/types";

const TITLE_LIMIT = 80;

// eBay's pre-owned condition tiers, matching the values the model returns.
const CONDITIONS: { value: string; label: string }[] = [
  { value: "NEW_WITH_TAGS", label: "New with tags" },
  { value: "NEW_NO_TAGS", label: "New without tags" },
  { value: "NEW_WITH_DEFECTS", label: "New with defects" },
  { value: "EXCELLENT", label: "Pre-owned · Excellent" },
  { value: "VERY_GOOD", label: "Pre-owned · Very good" },
  { value: "GOOD", label: "Pre-owned · Good" },
  { value: "FAIR", label: "Pre-owned · Fair" },
  { value: "FOR_PARTS_OR_NOT_WORKING", label: "For parts / not working" },
];

function formatPrice(value: ListingResult["suggested_price"]): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (n === undefined || Number.isNaN(n)) return "$0.00";
  return `$${n.toFixed(2)}`;
}

function priceToInput(value: ListingResult["suggested_price"]): string {
  const n = typeof value === "string" ? parseFloat(value) : value;
  return n === undefined || Number.isNaN(n) ? "" : String(n);
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function parseNumberVal(val: number | string | undefined): number | null {
  if (val === undefined || val === null || val === "") return null;
  const n = typeof val === "number" ? val : parseFloat(String(val).replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
}

function formatDimensionsSummary(dim?: ItemDimensions): string {
  if (!dim) return "Other measurements in the photos";
  const unit = dim.unit ?? "in";
  const parts: string[] = [];
  const h = String(dim.height ?? "").trim();
  const w = String(dim.width ?? "").trim();
  const d = String(dim.depth ?? "").trim();
  if (h) parts.push(`${h}" H`);
  if (w) parts.push(`${w}" W`);
  if (d) parts.push(`${d}" D`);
  if (parts.length === 0) return "Other measurements in the photos";
  return `${parts.join(" × ")} (${unit}) — other measurements in the photos`;
}

function estimatePackageFromItem(dim?: ItemDimensions): PackageDimensions | undefined {
  if (!dim) return undefined;
  const h = parseNumberVal(dim.height);
  const w = parseNumberVal(dim.width);
  const d = parseNumberVal(dim.depth);
  if (h === null && w === null && d === null) return undefined;

  // Add a standard 2" cushion buffer on each axis when present.
  const buffer = 2;
  return {
    length: w !== null ? Number((w + buffer).toFixed(1)) : undefined,
    width: d !== null ? Number((d + buffer).toFixed(1)) : undefined,
    height: h !== null ? Number((h + buffer).toFixed(1)) : undefined,
    unit: dim.unit ?? "in",
    estimatedFromItem: true,
  };
}

function parseSourcerString(raw: string): ParsedSourcerString {
  const segments = raw
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);

  const parsed: ParsedSourcerString = {
    raw,
    unrecognizedSegments: [],
  };

  for (const seg of segments) {
    const idx = seg.indexOf(":");
    if (idx === -1) {
      parsed.unrecognizedSegments?.push(seg);
      continue;
    }
    const key = seg.slice(0, idx).trim().toUpperCase();
    const val = seg.slice(idx + 1).trim();

    if (key === "SKU") {
      parsed.sku = val;
    } else if (key === "ERA" || key === "TIME PERIOD" || key === "PERIOD") {
      parsed.era = val;
    } else if (key === "DIM" || key === "DIMENSIONS") {
      const dims: ItemDimensions = { unit: "in" };
      const hMatch = val.match(/\bH(?:EIGHT)?\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/i);
      const wMatch = val.match(/\bW(?:IDTH)?\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/i);
      const dMatch = val.match(/\bD(?:EPTH)?\s*[:=]?\s*([0-9]+(?:\.[0-9]+)?)/i);
      if (hMatch) dims.height = hMatch[1];
      if (wMatch) dims.width = wMatch[1];
      if (dMatch) dims.depth = dMatch[1];

      if (!hMatch && !wMatch && !dMatch) {
        const nums = val.match(/[0-9]+(?:\.[0-9]+)?/g);
        if (nums?.[0]) dims.height = nums[0];
        if (nums?.[1]) dims.width = nums[1];
        if (nums?.[2]) dims.depth = nums[2];
      }
      if (/\bcm\b/i.test(val)) dims.unit = "cm";
      parsed.dimensions = dims;
    } else if (key === "STYLE") {
      parsed.style = val;
    } else if (key === "COND" || key === "CONDITION" || key === "NOTES") {
      parsed.condition = val;
    } else if (key === "PKG_WT" || key === "PKG WT" || key === "WEIGHT") {
      parsed.packageWeight = val;
    } else if (key === "KEYWORDS" || key === "KW") {
      parsed.keywords = val
        .split(",")
        .map((k) => k.trim())
        .filter(Boolean)
        .slice(0, 10);
    } else {
      parsed.unrecognizedSegments?.push(seg);
    }
  }

  return parsed;
}

function buildVintageDescriptionHtml(params: {
  intro: string;
  era: string;
  dimensionsText: string;
  style: string;
  conditionText: string;
  keywords: string[];
  sku: string;
}): string {
  const safeIntro = escapeHtml(
    params.intro.trim() ||
      "A curated vintage find from Chloe's Vintage Kloset with authentic character and timeless appeal.",
  );
  const safeEra = escapeHtml(params.era.trim() || "Vintage");
  const safeDim = escapeHtml(params.dimensionsText.trim());
  const safeStyle = escapeHtml(params.style.trim() || "Vintage");
  const safeCond = escapeHtml(
    params.conditionText.trim() || "See photos and notes for full details.",
  );
  const kwLine = escapeHtml(params.keywords.slice(0, 10).join(", "));
  const safeSku = escapeHtml(params.sku.trim());

  const lines: string[] = [
    `<p>${safeIntro}</p>`,
    `<p><strong>• Time Period:</strong> ${safeEra}<br />`,
    `<strong>• Dimensions:</strong> ${safeDim}<br />`,
    `<strong>• Style:</strong> ${safeStyle}<br />`,
    `<strong>• Condition:</strong> ${safeCond}</p>`,
    `<p><strong>Shipping &amp; Handling:</strong><br />`,
    `I take great pride in my <strong>excellent shipping skills</strong>, ensuring every item is securely packaged for a safe arrival. Your order will be processed and <strong>shipped within 2 business days</strong>.</p>`,
    `<p><strong>International Buyers:</strong><br />`,
    `Please note that the international handling fee helps cover the cost of extra <strong>taxes and duties</strong>.</p>`,
  ];

  if (kwLine) {
    lines.push(`<p>${kwLine}</p>`);
  }
  if (safeSku) {
    lines.push(`<p>SKU: ${safeSku}</p>`);
  }

  return lines.join("\n");
}

function extractShortIntro(existingDescription: string, titleFallback: string): string {
  const plain = existingDescription
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .trim();
  const firstBlock = plain.split(/\n\s*\n/)[0]?.trim();
  if (
    firstBlock &&
    !firstBlock.startsWith("•") &&
    !firstBlock.startsWith("Shipping & Handling")
  ) {
    return firstBlock;
  }
  return `A curated vintage find from Chloe's Vintage Kloset — ${titleFallback || "classic piece with timeless character"}.`;
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(t);
  }, [copied]);
  return (
    <button
      type="button"
      className="btn-ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
        } catch {
          /* clipboard blocked */
        }
      }}
    >
      {copied ? "✓ Copied" : `📋 Copy ${label}`}
    </button>
  );
}

interface ListingCardProps {
  group: ItemGroup;
  photoById: (id: string) => Photo | undefined;
  ebayConnected: boolean;
  onGroupEdit: (id: string, patch: Partial<ItemGroup>) => void;
  onEdit: (groupId: string, patch: Partial<ListingResult>) => void;
  onRenameSku: (groupId: string, sku: string) => void;
  onRetry: (groupId: string) => void;
  onPost: (groupId: string) => void;
}

export function ListingCard({
  group,
  photoById,
  ebayConnected,
  onEdit,
  onGroupEdit,
  onRenameSku,
  onRetry,
  onPost,
}: ListingCardProps) {
  const [open, setOpen] = useState(true);
  const [pasteText, setPasteText] = useState(group.sourcerPaste ?? "");
  const [parseFeedback, setParseFeedback] = useState<string | null>(null);

  const listing = group.listing;
  const cover = photoById(group.photoIds[0]);

  useEffect(() => {
    if (group.sourcerPaste !== undefined && group.sourcerPaste !== pasteText) {
      setPasteText(group.sourcerPaste);
    }
  }, [group.sourcerPaste]);

  const specifics = useMemo(() => {
    const entries = Object.entries(listing?.item_specifics ?? {});
    return entries.filter(
      ([k, v]) => v && String(v).trim() !== "" && !k.startsWith("---"),
    );
  }, [listing?.item_specifics]);

  const titleLen = listing?.title?.length ?? 0;

  const sizeRequired = SIZE_REQUIRED_CATEGORIES.has(listing?.category ?? "");
  const sizeMissing = sizeRequired && !(listing?.size ?? "").trim();

  const priceNum =
    typeof listing?.suggested_price === "string"
      ? parseFloat(listing.suggested_price)
      : listing?.suggested_price;
  const priceMissing =
    group.status === "done" &&
    (priceNum === undefined || Number.isNaN(priceNum) || priceNum <= 0);

  const eraValue = group.era ?? listing?.era ?? "";
  const styleValue = group.style ?? listing?.style ?? "";
  const dimsValue: ItemDimensions = group.itemDimensions ??
    listing?.item_dimensions ?? { unit: "in" };
  const pkgWeightValue = group.packageWeight ?? listing?.package_weight ?? "";
  const pkgDimsValue: PackageDimensions | undefined =
    group.packageDimensions ?? listing?.package_dimensions;
  const keywordsList: string[] =
    group.keywords ?? listing?.seo_keywords ?? listing?.search_terms ?? [];

  function syncDescription(overrides?: {
    era?: string;
    style?: string;
    dimensions?: ItemDimensions;
    conditionNotes?: string;
    keywords?: string[];
    sku?: string;
    title?: string;
    description?: string;
  }) {
    if (!listing) return;
    const nextEra = overrides?.era ?? eraValue;
    const nextStyle = overrides?.style ?? styleValue;
    const nextDims = overrides?.dimensions ?? dimsValue;
    const nextCondNotes =
      overrides?.conditionNotes ?? listing.condition_notes ?? listing.condition ?? "";
    const nextKeywords = overrides?.keywords ?? keywordsList;
    const nextSku = overrides?.sku ?? group.sku;
    const baseDesc = overrides?.description ?? listing.description;
    const intro = extractShortIntro(
      baseDesc,
      overrides?.title ?? listing.title ?? group.name,
    );

    const formatted = buildVintageDescriptionHtml({
      intro,
      era: nextEra,
      dimensionsText: formatDimensionsSummary(nextDims),
      style: nextStyle,
      conditionText: nextCondNotes,
      keywords: nextKeywords,
      sku: nextSku,
    });

    onEdit(group.id, {
      era: nextEra,
      style: nextStyle,
      item_dimensions: nextDims,
      measurements: formatDimensionsSummary(nextDims),
      description: formatted,
    });
  }

  function handleSourcerPasteApply(rawInput: string) {
    setPasteText(rawInput);
    const parsed = parseSourcerString(rawInput);

    const nextSku = parsed.sku || group.sku;
    if (parsed.sku && parsed.sku !== group.sku) {
      onRenameSku(group.id, parsed.sku);
    }

    const nextDims: ItemDimensions = {
      ...dimsValue,
      ...(parsed.dimensions ?? {}),
    };
    const estPkg = estimatePackageFromItem(nextDims);
    const nextPkgWeight = parsed.packageWeight ?? pkgWeightValue;
    const nextKeywords =
      parsed.keywords && parsed.keywords.length > 0 ? parsed.keywords : keywordsList;
    const nextEra = parsed.era ?? eraValue;
    const nextStyle = parsed.style ?? styleValue;

    onGroupEdit(group.id, {
      sourcerPaste: rawInput,
      era: nextEra,
      style: nextStyle,
      itemDimensions: nextDims,
      packageWeight: nextPkgWeight,
      packageDimensions: estPkg ?? pkgDimsValue,
      keywords: nextKeywords,
    });

    if (listing) {
      const nextNotes = parsed.condition ?? listing.condition_notes ?? "";
      const intro = extractShortIntro(listing.description, listing.title || group.name);
      const formatted = buildVintageDescriptionHtml({
        intro,
        era: nextEra,
        dimensionsText: formatDimensionsSummary(nextDims),
        style: nextStyle,
        conditionText: nextNotes,
        keywords: nextKeywords,
        sku: nextSku,
      });

      onEdit(group.id, {
        era: nextEra,
        style: nextStyle,
        item_dimensions: nextDims,
        measurements: formatDimensionsSummary(nextDims),
        package_weight: nextPkgWeight,
        package_dimensions: estPkg ?? pkgDimsValue,
        condition_notes: nextNotes,
        seo_keywords: nextKeywords,
        description: formatted,
      });
    }

    const appliedParts: string[] = [];
    if (parsed.sku) appliedParts.push("SKU");
    if (parsed.era) appliedParts.push("Era");
    if (parsed.dimensions) appliedParts.push("Dimensions");
    if (parsed.style) appliedParts.push("Style");
    if (parsed.condition) appliedParts.push("Condition/Notes");
    if (parsed.packageWeight) appliedParts.push("Pkg Wt");
    if (parsed.keywords?.length) appliedParts.push(`${parsed.keywords.length} Keywords`);

    setParseFeedback(
      appliedParts.length > 0
        ? `Filled: ${appliedParts.join(", ")}`
        : "No recognized fields found yet.",
    );
  }

  function handleDimensionChange(axis: "height" | "width" | "depth", rawVal: string) {
    const nextDims: ItemDimensions = {
      ...dimsValue,
      [axis]: rawVal,
    };
    const estPkg = estimatePackageFromItem(nextDims);
    onGroupEdit(group.id, {
      itemDimensions: nextDims,
      ...(estPkg ? { packageDimensions: estPkg } : {}),
    });
    syncDescription({ dimensions: nextDims });
  }

  return (
    <article className={`listing-card status-${group.status}`}>
      <header className="listing-card-head" onClick={() => setOpen((o) => !o)}>
        {cover && (
          // eslint-disable-next-line @next/next/no-img-element
          <img className="listing-cover" src={cover.previewUrl} alt="" />
        )}
        <div className="listing-card-title">
          <strong>
            {group.sku && <span className="sku-tag">{group.sku}</span>}
            {listing?.title || group.name}
          </strong>
          <span className="listing-card-sub">
            {group.status === "writing" && (
              <>
                <span className="spinner small" aria-hidden="true" /> Writing…
              </>
            )}
            {group.status === "done" &&
              (priceMissing ? (
                <span style={{ color: "var(--color-danger)" }}>
                  ⚠️ needs a price
                </span>
              ) : (
                <>
                  {formatPrice(listing?.suggested_price)} ·{" "}
                  {draftIssues(group).length ? "needs review" : "ready"}
                </>
              ))}
            {group.status === "error" && (
              <span style={{ color: "var(--color-danger)" }}>
                ⚠️ {group.error || "Failed"}
              </span>
            )}
            {group.status === "idle" && "Waiting…"}
          </span>
        </div>
        {group.status === "error" ? (
          <button
            type="button"
            className="btn-ghost"
            onClick={(e) => {
              e.stopPropagation();
              onRetry(group.id);
            }}
          >
            ↻ Retry
          </button>
        ) : (
          <span className="chevron" aria-hidden="true">
            {open ? "▾" : "▸"}
          </span>
        )}
      </header>

      {open && listing && group.status === "done" && (
        <fieldset
          className="listing-card-body"
          disabled={
            group.postStatus === "posted" || group.postStatus === "posting"
          }
        >
          {/* Top Sourcer Paste Bar — sits above the Title */}
          <div className="result-field sourcer-paste-box">
            <label htmlFor={`sourcer-paste-${group.id}`}>
              Sourcer Paste String
            </label>
            <input
              id={`sourcer-paste-${group.id}`}
              type="text"
              placeholder="SKU: KVK202669 | ERA: Circa 1950s–1970s | DIM: H 9.5in x W 4in x D 3in | STYLE: Mid-Century Modern | COND: Mint/Excellent | PKG_WT: 2 lb 4 oz | KEYWORDS: kw1, kw2, ..."
              value={pasteText}
              onChange={(e) => handleSourcerPasteApply(e.target.value)}
              onPaste={(e) => {
                const pasted = e.clipboardData.getData("text");
                if (pasted) {
                  e.preventDefault();
                  handleSourcerPasteApply(pasted);
                }
              }}
            />
            {parseFeedback && (
              <div className="copy-row">
                <span className="comps-line">{parseFeedback}</span>
              </div>
            )}
          </div>

          <div className="result-field">
            <label>
              Title
              <span className={`count${titleLen > TITLE_LIMIT ? " over" : ""}`}>
                {titleLen}/{TITLE_LIMIT}
              </span>
            </label>
            <input
              type="text"
              className="title-input"
              value={listing.title}
              onChange={(e) => onEdit(group.id, { title: e.target.value })}
            />
            <div className="copy-row">
              <CopyButton text={listing.title} label="title" />
            </div>
          </div>

          <div className="meta-row">
            <div className="stat editable">
              <label className="k" htmlFor={`sku-${group.id}`}>
                SKU
              </label>
              <input
                id={`sku-${group.id}`}
                type="text"
                className="size-input"
                value={group.sku}
                disabled={group.postStatus === "posted"}
                onChange={(e) => {
                  onRenameSku(group.id, e.target.value);
                  syncDescription({ sku: e.target.value });
                }}
              />
            </div>

            <div
              className={`stat editable${priceMissing ? " needs-attention" : ""}`}
            >
              <label className="k" htmlFor={`price-${group.id}`}>
                Price
              </label>
              <div className="price-input">
                <span aria-hidden="true">$</span>
                <input
                  id={`price-${group.id}`}
                  type="number"
                  min="0"
                  step="0.01"
                  inputMode="decimal"
                  value={priceToInput(listing.suggested_price)}
                  onChange={(e) =>
                    onEdit(group.id, {
                      suggested_price:
                        e.target.value === "" ? "" : Number(e.target.value),
                    })
                  }
                />
              </div>
              {group.comps?.ok && group.comps.median !== undefined && (
                <span className="comps-line" title={group.comps.basis}>
                  Market: {group.comps.count} similar active listings, $
                  {group.comps.low?.toFixed(0)}–${group.comps.high?.toFixed(0)}
                  {" · "}
                  <button
                    type="button"
                    className="comps-use"
                    onClick={() =>
                      onEdit(group.id, {
                        suggested_price:
                          group.comps!.listPrice ?? group.comps!.median,
                      })
                    }
                  >
                    {group.comps.listPrice !== undefined
                      ? `use $${group.comps.listPrice.toFixed(2)} (median + markup)`
                      : `use median $${group.comps.median.toFixed(2)}`}
                  </button>
                </span>
              )}
            </div>

            <div className="stat editable">
              <label className="k" htmlFor={`cond-${group.id}`}>
                Condition
              </label>
              <select
                id={`cond-${group.id}`}
                value={listing.condition ?? "GOOD"}
                onChange={(e) =>
                  onEdit(group.id, {
                    condition: e.target.value,
                    ebay_condition: "",
                  })
                }
              >
                {listing.condition &&
                  !CONDITIONS.some((c) => c.value === listing.condition) && (
                    <option value={listing.condition}>
                      {listing.condition.replace(/_/g, " ")}
                    </option>
                  )}
                {CONDITIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Typeable Era input + quick dropdown selector */}
            <div className="stat editable">
              <label className="k" htmlFor={`era-${group.id}`}>
                Era
              </label>
              <input
                id={`era-${group.id}`}
                type="text"
                className="size-input"
                placeholder="e.g. Circa 1950s–1970s"
                value={eraValue}
                onChange={(e) => {
                  const val = e.target.value;
                  onGroupEdit(group.id, { era: val });
                  syncDescription({ era: val });
                }}
              />
              <select
                aria-label="Era quick select"
                value={
                  ERA_QUICK_FILL_OPTIONS.includes(
                    eraValue as (typeof ERA_QUICK_FILL_OPTIONS)[number],
                  )
                    ? eraValue
                    : ""
                }
                onChange={(e) => {
                  if (!e.target.value) return;
                  onGroupEdit(group.id, { era: e.target.value });
                  syncDescription({ era: e.target.value });
                }}
              >
                <option value="">Quick era…</option>
                {ERA_QUICK_FILL_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </div>

            {/* Height / Width / Depth number boxes (styled like Price) */}
            <div className="stat editable">
              <span className="k">Dimensions (H × W × D)</span>
              <div className="price-input">
                <input
                  id={`dim-h-${group.id}`}
                  type="number"
                  min="0"
                  step="0.1"
                  inputMode="decimal"
                  placeholder="H"
                  aria-label="Height"
                  value={dimsValue.height ?? ""}
                  onChange={(e) => handleDimensionChange("height", e.target.value)}
                />
                <span aria-hidden="true">×</span>
                <input
                  id={`dim-w-${group.id}`}
                  type="number"
                  min="0"
                  step="0.1"
                  inputMode="decimal"
                  placeholder="W"
                  aria-label="Width"
                  value={dimsValue.width ?? ""}
                  onChange={(e) => handleDimensionChange("width", e.target.value)}
                />
                <span aria-hidden="true">×</span>
                <input
                  id={`dim-d-${group.id}`}
                  type="number"
                  min="0"
                  step="0.1"
                  inputMode="decimal"
                  placeholder="D"
                  aria-label="Depth"
                  value={dimsValue.depth ?? ""}
                  onChange={(e) => handleDimensionChange("depth", e.target.value)}
                />
              </div>
              {pkgDimsValue &&
                (pkgDimsValue.length || pkgDimsValue.width || pkgDimsValue.height) && (
                  <span className="comps-line">
                    Est. box: {pkgDimsValue.length ?? "—"} ×{" "}
                    {pkgDimsValue.width ?? "—"} × {pkgDimsValue.height ?? "—"}{" "}
                    {pkgDimsValue.unit ?? "in"}
                  </span>
                )}
            </div>

            <div className="stat editable">
              <label className="k" htmlFor={`style-${group.id}`}>
                Style
              </label>
              <input
                id={`style-${group.id}`}
                type="text"
                className="size-input"
                placeholder="e.g. Mid-Century Modern"
                value={styleValue}
                onChange={(e) => {
                  onGroupEdit(group.id, { style: e.target.value });
                  syncDescription({ style: e.target.value });
                }}
              />
            </div>

            <div className="stat editable">
              <label className="k" htmlFor={`pkg-wt-${group.id}`}>
                Pkg Wt
              </label>
              <input
                id={`pkg-wt-${group.id}`}
                type="text"
                className="size-input"
                placeholder="e.g. 2 lb 4 oz"
                value={pkgWeightValue}
                onChange={(e) => {
                  onGroupEdit(group.id, { packageWeight: e.target.value });
                  onEdit(group.id, { package_weight: e.target.value });
                }}
              />
            </div>

            {listing.brand && (
              <div className="stat">
                <div className="k">Brand</div>
                <div className="v">{listing.brand}</div>
              </div>
            )}
            {(sizeRequired || listing.size) && (
              <div
                className={`stat editable${sizeMissing ? " needs-attention" : ""}`}
              >
                <label className="k" htmlFor={`size-${group.id}`}>
                  Size
                </label>
                <input
                  id={`size-${group.id}`}
                  type="text"
                  className="size-input"
                  value={listing.size ?? ""}
                  placeholder={sizeRequired ? "e.g. M, 32x34, 10.5" : "—"}
                  onChange={(e) => onEdit(group.id, { size: e.target.value })}
                />
              </div>
            )}
          </div>

          <div className="result-field">
            <label htmlFor={`cond-notes-${group.id}`}>
              Condition / Testing Notes
            </label>
            <input
              id={`cond-notes-${group.id}`}
              type="text"
              className="size-input"
              placeholder="Condition notes from sourcer or inspection"
              value={listing.condition_notes ?? ""}
              onChange={(e) => {
                const notes = e.target.value;
                onEdit(group.id, { condition_notes: notes });
                syncDescription({ conditionNotes: notes });
              }}
            />
          </div>

          <div className="result-field">
            <label htmlFor={`keywords-${group.id}`}>
              Keywords (10)
            </label>
            <input
              id={`keywords-${group.id}`}
              type="text"
              className="size-input"
              placeholder="10 comma-separated search keywords"
              value={keywordsList.join(", ")}
              onChange={(e) => {
                const kws = e.target.value
                  .split(",")
                  .map((k) => k.trim())
                  .filter(Boolean)
                  .slice(0, 10);
                onGroupEdit(group.id, { keywords: kws });
                onEdit(group.id, { seo_keywords: kws });
                syncDescription({ keywords: kws });
              }}
            />
          </div>

          {sizeMissing && (
            <p className="size-warning" role="alert">
              ⚠️ No size found on the tag. eBay now blocks apparel listings
              without a standard size — check the photos or measure the item,
              then fill in Size above before posting.
            </p>
          )}

          {priceMissing && (
            <p className="size-warning" role="alert">
              ⚠️ No price yet — the analysis couldn&rsquo;t estimate one for
              this item. Set a price above before posting
              {group.comps?.ok ? " (see the market check under Price)" : ""}.
            </p>
          )}

          <div className="result-field">
            <label>Description</label>
            <textarea
              value={listing.description}
              onChange={(e) =>
                onEdit(group.id, { description: e.target.value })
              }
              rows={10}
            />
            <div className="copy-row">
              <CopyButton text={listing.description} label="description" />
            </div>
          </div>

          <button type="button" onClick={() => onRetry(group.id)}>
            Re-analyze selected photos (replaces this draft)
          </button>
          <DraftControls
            group={group}
            photoById={photoById}
            onGroupEdit={onGroupEdit}
          />
          {/* eBay posting */}
          {group.postStatus === "posted" ? (
            <>
              <p className="post-result ok">
                ✅ Posted to eBay
                {group.listingId ? (
                  <>
                    {" "}
                    ·{" "}
                    <a
                      href={`https://www.ebay.com/itm/${group.listingId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      View listing ↗
                    </a>
                  </>
                ) : null}
              </p>
              {(group.postWarnings ?? []).map((w) => (
                <p className="post-result warn" key={w}>
                  ⚠️ {w}
                </p>
              ))}
            </>
          ) : ebayConnected ? (
            <div className="post-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => onPost(group.id)}
                disabled={
                  group.postStatus === "posting" ||
                  draftIssues(group).length > 0
                }
              >
                {group.postStatus === "posting" ? (
                  <>
                    <span className="spinner" aria-hidden="true" /> Posting to
                    eBay…
                  </>
                ) : (
                  "🚀 Post this to eBay"
                )}
              </button>
              {group.postStatus === "error" && group.postError && (
                <p className="post-result err">⚠️ {group.postError}</p>
              )}
            </div>
          ) : (
            <p className="post-hint">
              Connect eBay (top of page) to post this listing.
            </p>
          )}
        </fieldset>
      )}
    </article>
  );
}
