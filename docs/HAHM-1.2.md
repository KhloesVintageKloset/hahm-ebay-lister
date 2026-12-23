# HAHM 1.2 — Deliver to eBay and Etsy

HAHM 1.1 was the original Listing Writer: it read photos and wrote eBay
listings with AI, then posted them live.

HAHM 1.2 adds a **Deliver** page (`/deliver`) for Khloe's Vintage Kloset:

- The Khloe's Vintage Kloset **Lister** writes the eBay and Etsy listings.
  Its **Copy for HAHM** button copies a package; paste it on the Deliver page.
- **No AI runs on the Deliver page**, so it costs nothing per item.
- **eBay**: HAHM checks the listing with eBay (category, required item
  specifics, condition), uploads the photos and **prepares** the listing on
  eBay without publishing it (`stageOnly`). Publishing happens only when you
  tap **Publish on eBay now**.
- **Etsy**: HAHM creates the listing as a **draft** in your shop, with photos.
  You review and publish it in Etsy's Shop Manager.
- eBay now defaults to **eBay Canada in Canadian dollars**
  (`EBAY_MARKETPLACE_ID=EBAY_CA`, tree 2, CAD).
- Return policies that don't accept returns (broken or defective only) can be used.

## Vercel environment variables

Already used by HAHM: `APP_SECRET`, `SESSION_SECRET` (32+ characters),
`EBAY_CLIENT_ID`, `EBAY_CLIENT_SECRET`, `EBAY_RU_NAME`, `APP_URL`.

New for Etsy:

- `ETSY_KEYSTRING` — from etsy.com/developers/your-apps
- `ETSY_SHARED_SECRET` — from the same page

In the Etsy app settings, add the callback URL:
`https://YOUR-APP.vercel.app/api/etsy/callback`

`ANTHROPIC_API_KEY` is only needed for the original AI Listing Writer page,
not for Deliver.
