# HAHM 1.8: "Ships from" setup

eBay only accepts listings from an app once the account has a ship-from
location. Sellers who list on eBay's own site don't have one, so "Ships from"
was blank and sending would have failed.

The eBay section now asks for the postal code once when there is no location,
and saves it to the seller's own eBay account. HAHM does not keep it.

`EBAY_LOCATION_POSTAL_CODE` was in the README but never did anything; removed.
