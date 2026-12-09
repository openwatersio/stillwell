/**
 * The feed's sites that are gauges MSQ archives, by feed site name: the
 * catalogue dataset that holds the gauge's archive, MSQ's station number from
 * its newest file's header, and the evidence. A pair is listed where the names
 * agree and the feed's position is within 2.5 km of the header's, which gives
 * it only to the minute; the two that differ in name say why. The pull request
 * that adds a pair confirms it by comparing the feed's values with a fit to the
 * archive. A feed site not listed is a gauge of its own.
 */
export const SITES: Record<string, { dataset: string; number: string; note: string }> = {
  bowen: {
    dataset: "bowen-tide-gauge-archived-interval-recordings",
    number: "061007A",
    note: "Bowen Storm Surge, 0.7 km from the feed's position.",
  },
  bundaberg: {
    dataset: "bundaberg-tide-gauge-archived-interval-recordings",
    number: "051011A",
    note: "Bundaberg (Burnett Heads) Port Gauge, 1.6 km from the feed's position.",
  },
  burnett: {
    dataset: "burnett-heads-tide-gauge-archived-interval-recordings",
    number: "051010A",
    note: "Burnett Heads Storm Surge, 1.2 km from the feed's position.",
  },
  cairns: {
    dataset: "cairns-tide-gauge-archived-interval-recordings",
    number: "100280",
    note: "Cairns Storm Surge No 7 Wharf, 1.8 km from the feed's position.",
  },
  capeferg: {
    dataset: "cape-ferguson-tide-gauge-archived-interval-recordings",
    number: "033007A",
    note: "Cape Ferguson Storm Surge, 1.5 km from the feed's position.",
  },
  cardwell: {
    dataset: "cardwell-tide-gauge-archived-interval-recordings",
    number: "035012A",
    note: "Cardwell Storm Surge, 1.8 km from the feed's position.",
  },
  cooktown: {
    dataset: "cooktown-tide-gauge-archived-interval-recordings",
    number: "066003A",
    note: "Cooktown Storm Surge, 2.1 km from the feed's position.",
  },
  goldcoast: {
    dataset: "gold-coast-seaway-tide-gauge-archived-interval-recordings",
    number: "045044A",
    note: "Gold Coast Seaway, 1.7 km from the feed's position.",
  },
  goldenbeach: {
    dataset: "military-jetty-pumicestone-passage-tide-gauge-archived-interval-recordings",
    number: "010011A",
    note: "Military Jetty Pumicestone Passage, 0.3 km from the feed's position. The names differ: the jetty is at Golden Beach.",
  },
  karumba: {
    dataset: "karumba-tide-gauge-archived-interval-recordings",
    number: "071004A",
    note: "Karumba Storm Surge, 0.6 km from the feed's position.",
  },
  kubin: {
    dataset: "kubin-moa-is-tide-gauge-archived-interval-recordings",
    number: "100542",
    note: "Kubin (Moa Is) Barge Ramp, 1.6 km from the feed's position.",
  },
  lucinda: {
    dataset: "lucinda-tide-gauge-archived-interval-recordings",
    number: "062006A",
    note: "Offshore Lucinda Storm Surge, 0.6 km from the feed's position.",
  },
  mackaynew: {
    dataset: "mackay-tide-gauge-archived-interval-recordings",
    number: "100826",
    note: "Mackay Storm Tide, 1.2 km from the feed's position.",
  },
  mooloolaba: {
    dataset: "mooloolaba-tide-gauge-archived-interval-recordings",
    number: "011008A",
    note: "Mooloolaba Storm Surge, 0.1 km from the feed's position.",
  },
  mossman: {
    dataset: "mossman-tide-gauge-archived-interval-recordings",
    number: "041014A",
    note: "Mossman Storm Surge, 2.2 km from the feed's position.",
  },
  mourilyan: {
    dataset: "mourilyan-tide-gauge-archived-interval-recordings",
    number: "063012A",
    note: "Mourilyan Storm Surge, 2.1 km from the feed's position.",
  },
  noosamunna: {
    dataset: "munna-point-noosa-river-tide-gauge-archived-interval-recordings",
    number: "101484",
    note: "Munna Point Bridge - Noosa River, 1.4 km from the feed's position.",
  },
  noosasandstg: {
    dataset: "noosa-sand-pumping-jetty-tide-gauge-archived-interval-recordings",
    number: "101684",
    note: "Noosa Sand Pumping Jetty, 2.3 km from the feed's position.",
  },
  portalma: {
    dataset: "port-alma-tide-gauge-archived-interval-recordings",
    number: "050008A",
    note: "Port Alma Storm Surge, 1.2 km from the feed's position.",
  },
  portdouglas: {
    dataset: "port-douglas-tide-gauge-archived-interval-recordings",
    number: "100923",
    note: "Port Douglas Storm Surge, 1.8 km from the feed's position.",
  },
  rosslyn: {
    dataset: "rosslyn-bay-tide-gauge-archived-interval-recordings",
    number: "024011A",
    note: "Rosslyn Bay, 2.0 km from the feed's position.",
  },
  scarborough: {
    dataset: "scarborough-tide-gauge-archived-interval-recordings",
    number: "048002B",
    note: "Scarborough Boat Harbour, 1.5 km from the feed's position.",
  },
  shorncliffe: {
    dataset: "shorncliffe-tide-gauge-archived-interval-recordings",
    number: "100903",
    note: "Shorncliffe Pier Storm Surge, 0.7 km from the feed's position.",
  },
  southtrees: {
    dataset: "south-trees-tide-gauge-archived-interval-recordings",
    number: "052026A",
    note: "South Trees Storm Surge, 1.5 km from the feed's position.",
  },
  tangalooma: {
    dataset: "tangalooma-jetty-tide-gauge-archived-interval-recordings",
    number: "101023",
    note: "Tangalooma Jetty, 1.3 km from the feed's position.",
  },
  tewantinmb: {
    dataset: "tewantin-noosa-river-tide-gauge-archived-interval-recordings",
    number: "101465",
    note: "Memorial Avenue Bridge - Noosa River, 1.6 km from the feed's position.",
  },
  thursdayisland: {
    dataset: "thursday-island-tide-gauge-archived-interval-recordings",
    number: "057022B",
    note: "Thursday Island, 0.6 km from the feed's position.",
  },
  tincanbay: {
    dataset: "tin-can-bay-snapper-creek-tide-gauge-archived-interval-recordings",
    number: "013003A",
    note: "Tin Can Bay Snapper Creek, 1.4 km from the feed's position.",
  },
  townsville: {
    dataset: "townsville-tide-gauge-archived-interval-recordings",
    number: "100447",
    note: "Townsville Berth 1 Pumphouse, 2.1 km from the feed's position.",
  },
  townsvillecard: {
    dataset: "townsville-north-cardinal-beacon",
    number: "101343",
    note: "North Cardinal Beacon - Townsville, 1.5 km from the feed's position.",
  },
  urangan: {
    dataset: "urangan-tide-gauge-archived-interval-recordings",
    number: "058009B",
    note: "Urangan Storm Surge, 1.8 km from the feed's position.",
  },
  weipanx: {
    dataset: "weipa-tide-gauge-archived-interval-recordings",
    number: "100281",
    note: "Weipa (VTS), 1.4 km from the feed's position.",
  },
  whyteislandnx: {
    dataset: "brisbane-bar-tide-gauge-archived-interval-recordings",
    number: "046046A",
    note: "Brisbane Bar, 0.8 km from the feed's position. The names differ: MSQ's live file for this gauge is `Whyte_Island.txt`.",
  },
};

/**
 * Each feed site's name, as the state's storm-tide and tide monitoring site
 * pages give it (https://www.qld.gov.au/environment/coasts-waterways/beach/storm/storm-sites,
 * https://www.qld.gov.au/environment/coasts-waterways/beach/tide-sites). Neither
 * names Laguna Quays, which the feed's catalogue entry lists, Poruma, named for
 * its island, or Townsville's North Cardinal Beacon, named for MSQ's archive. A
 * site not here goes by the feed's code.
 */
export const NAMES: Record<string, string> = {
  abellpoint: "Abell Point Marina",
  bananabank: "Banana Bank",
  birkdale: "Birkdale",
  boigu: "Boigu Island",
  boigultg: "Boigu Jetty",
  bowen: "Bowen",
  bundaberg: "Bundaberg Port",
  burketown: "Burketown",
  burnett: "Burnett Heads",
  cairns: "Cairns",
  capeferg: "Cape Ferguson",
  cardwell: "Cardwell",
  clumppoint: "Clump Point",
  cooktown: "Cooktown",
  coombabahst: "Coombabah Lake South",
  dalbay: "Dalrymple Bay",
  donnybrook: "Donnybrook",
  goldcoast: "Gold Coast",
  goldenbeach: "Golden Beach",
  hallsbay: "Halls Bay",
  iama: "Iama Island",
  karumba: "Karumba",
  kubin: "Moa Island (Kubin)",
  lagunaltg: "Laguna Quays",
  lucinda: "Lucinda",
  lucindatemp: "Lucinda Inshore",
  mackaynew: "Mackay",
  maroochydore: "Maroochydore",
  mooloolaba: "Mooloolaba",
  morningtonA: "Mornington Island",
  mossman: "Mossman",
  mourilyan: "Mourilyan",
  noosamunna: "Noosa River - Munna Point",
  noosasandstg: "Noosa River Sand Jetty",
  palmcove: "Palm Cove",
  portalma: "Port Alma",
  portdouglas: "Port Douglas",
  poruma: "Poruma",
  rabybay: "Raby Bay",
  rosslyn: "Rosslyn Bay",
  scarborough: "Scarborough",
  seaforth: "Seaforth",
  shorncliffe: "Shorncliffe",
  southtrees: "South Trees Island",
  stpauls: "Moa Island (St Pauls)",
  tangalooma: "Tangalooma Jetty",
  tewantinmb: "Noosa River - Tewantin",
  thursdayisland: "Thursday Island",
  tincanbay: "Tin Can Bay",
  townsville: "Townsville",
  townsvillecard: "Townsville North Cardinal Beacon",
  tuan: "Tuan",
  tweedsbj: "Tweed Sand Bypass Jetty",
  ugar: "Ugar Island",
  urangan: "Urangan",
  warraber: "Warraber",
  weipanx: "Weipa",
  whyteislandnx: "Brisbane Bar (Whyte Island)",
};
