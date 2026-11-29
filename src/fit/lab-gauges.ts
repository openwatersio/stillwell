import { GAUGES } from "./residual-spectrum.ts";

/**
 * Gauges added to the residual spectra's for the comparison of lists, from
 * kinds of water those don't hold: the southern hemisphere, coasts with a
 * mainly diurnal tide, the Mediterranean and the Baltic, ice, tidal rivers
 * above their estuaries, and large tides on other shelves.
 */
// prettier-ignore
export const WIDER: string[] = [
  // The Antarctic Peninsula, New Zealand, Australia, Chile and Peru, and islands of the Pacific and Indian Oceans.
  ...["700", "071", "335", "333", "331", "175", "168", "166", "169", "334", "336", "165a", "081", "684", "093", "015", "023", "103", "151", "149", "171"].map((id) => `uhslc/${id}`),
  // Southeast Asia, where the tide is mainly diurnal in places, Hong Kong and Japan.
  ...["370", "328", "326a", "322a", "140a", "699", "329", "386a", "389a", "355", "362", "353", "349", "364", "360", "347"].map((id) => `uhslc/${id}`),
  // Ceuta, La Coruña, Ponta Delgada, St. John's, Churchill, Prudhoe Bay, Victoria, Prince Rupert, Astoria, Balboa and San Juan.
  ...["207", "830", "211", "276", "274", "579", "543a", "540", "572a", "302", "245"].map((id) => `uhslc/${id}`),
  // France: Brest, Saint-Malo, Le Havre, Dunkerque, the Loire from Saint-Nazaire to Nantes, the Adour, the Mediterranean and Réunion.
  ...["3", "410", "4", "2", "37", "399", "397", "398", "94", "524", "68", "339", "300", "110"].map((id) => `refmar/${id}`),
  // Kwajalein, an open-ocean atoll with a small tide, and Wilmington, on the dredged Cape Fear River.
  ...["055", "750a"].map((id) => `uhslc/${id}`),
  // Sweden, from the Skagerrak to the Bothnian Bay.
  ...["2083", "2069", "2088", "2056", "2157", "2111", "2110"].map((id) => `smhi/${id}`),
];

/** Every gauge the selection lab holds: the residual spectra's and the added ones. */
export const LAB_GAUGES: string[] = [...GAUGES, ...WIDER];
