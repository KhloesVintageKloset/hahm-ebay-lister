# HAHM 1.6: copy prompt for Etsy

Under the Create Etsy draft button, HAHM shows the Canada, United States and
Everywhere else prices with copy buttons, for Etsy's Domestic and global
pricing. Etsy's API accepts only one price, so these are pasted in by hand.

The US price comes from the package's optional `etsy.usPrice`. It is worked out
from the inventory sheet's Duty estimate so the seller keeps about the same as
on a Canadian sale:

    US price = (0.9 x Etsy price + 2.99) / (0.9 - (Duty - 2.99) / Etsy price), rounded up

0.9 allows for Etsy taking about 10%, and 2.99 is the flat Zonos fee with the
photo discount.

The same box shows the US duty and fees estimate, the HS code (written the way
Zonos takes it, 7013.99.9090) and the country of origin, each with a copy
button. They come from the package's `dutyEstimate`, `hsCode` and
`originCountry`, which the app reads from the inventory sheet.
