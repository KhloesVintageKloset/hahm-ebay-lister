# HAHM 2.2: eBay's new listing system

Before, HAHM used eBay's Inventory API. Those listings don't show in Seller Hub
until published and reportedly can't be edited there afterwards. HAHM now uses
the Listing API (GraphQL).

- "Check it" has eBay check the whole listing and give its fees. Posts nothing.
- "Schedule it" puts it on eBay with a start date up to 3 weeks ahead. It goes
  live by itself then. It can be cancelled from HAHM.
- Scheduling is only possible after a check of exactly the same listing.
- eBay must be reconnected once for the new permission (sell.listing).
- Not yet confirmed: whether these listings can be edited by hand on eBay.
