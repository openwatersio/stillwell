/**
 * Decisions `npm run meds:catalog` (scripts/meds-catalog.ts) applies to the
 * MEDS records it would otherwise keep, by MEDS station number.
 */

/**
 * Gauges in the United States whose MEDS station page doesn't say so (its
 * province is `N/A`, or a Canadian one), left out of the catalogue as the script
 * leaves out a page whose province is `USA`: their own agency's record is the
 * original, and CHS's terms are for Canadian waters. GESLA lists them as
 * Canadian only because MEDS contributed them.
 */
export const ABROAD: Record<string, string> = {
  "7037": "Sekiu (Clallam Bay), Washington",
  "7050": "Crescent Bay, Washington",
  "7060": "Port Angeles, Washington",
  "7505": "Patos Island, Washington; its page says BC",
  "7564": "Ferndale, Washington; its page says BC",
  "14505": "Ogdensburg, New York",
  "14805": "Long Sault Dam, at Massena, New York; its page says ON",
  "14855": "Massena Point, New York; its page says ON",
};
