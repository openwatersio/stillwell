import { CHART_ABOVE_M, FIXED_CHARTS } from "../datums.ts";
import { fitLats, readSourceFits, type SourceFits } from "../fit/datum-checks.ts";
import { sources } from "../sources/index.ts";
import { lastWritten, readStationList } from "../store/parquet.ts";
import { fitDatumsPath, fitsPath, stationsPath } from "../store/paths.ts";
import type { Migration } from "../jobs/migrations.ts";

/** Rounded as the rule rounds it. */
const round = (m: number) => Math.round(m * 1e4) / 1e4;

/** When a file was last written, or 0 where there's none. */
const writtenOrNone = (path: string) => lastWritten(path).catch(() => 0);

// `chart_datum` is worked out at publish, so the rule for fixed chart surfaces reaches `stations.parquet` at the
// next one. This publishes now, and reads the rule back from `stations.parquet` and each source's fits, with the
// fits publish read. Monthly's fits rewrite a source's fit files in its own group, so a source whose fit files
// are newer than `stations.parquet` is left out of the read-back rather than tested against fits publish didn't see.
export default {
  description:
    "Name a fixed chart datum only where it stands near the LAT of the station's own fit",
  steps: [
    { ingest: "publish" },
    {
      check: `no station names SKN or CD more than ${CHART_ABOVE_M} m above the LAT of its own fit, none that names nothing leaves its source's within that unnamed, some name one within it, and some hold the one their source charts to above it without the name`,
      async verify(store) {
        const stations = (await readStationList(stationsPath(store))) ?? [];
        const published = await writtenOrNone(stationsPath(store));
        const fits = new Map<string, SourceFits>();
        const newer: string[] = [];
        for (const source of new Set(stations.map((s) => s.source))) {
          if (!stations.some((s) => s.source === source && s.tidal === true)) continue;
          const written = await Promise.all(
            [fitsPath(store, source), fitDatumsPath(store, source)].map(writtenOrNone),
          );
          if (written.some((t) => t > published)) newer.push(source);
          // A source whose fits can't be read fails the check, as it would leave every station untested.
          else fits.set(source, await readSourceFits(store, source));
        }
        const lats = fitLats(stations, fits);
        let [within, refused] = [0, 0];
        for (const s of stations) {
          const fit = lats.get(s.id);
          if (!fit || fit.rms_m === null || fit.rms_m > CHART_ABOVE_M) continue;
          const offsets: Record<string, number> = { ...s.datums, [s.datum]: 0 };
          const charts = sources[s.source]?.metadata.chart_datum;
          for (const surface of FIXED_CHARTS) {
            const at = offsets[surface];
            if (at === undefined) continue;
            const above = round(fit.lat_m - at);
            if (s.chart_datum === surface) {
              if (above > CHART_ABOVE_M)
                throw new Error(`${s.id} names ${surface}, ${above} m above its fit's LAT`);
              within++;
            } else if (above > CHART_ABOVE_M && charts === surface) refused++;
            // The other way: a station that names nothing, whose source charts to this surface, names it within the limit.
            else if (above <= CHART_ABOVE_M && s.chart_datum === null && charts === surface)
              throw new Error(`${s.id} doesn't name ${surface}, ${above} m above its fit's LAT`);
          }
        }
        const left = newer.length ? `; left out ${newer.join(", ")}, refitted since` : "";
        // A read that came back short would pass the loop above with nothing in it.
        if (!within || !refused)
          throw new Error(
            `${within} stations name SKN or CD within ${CHART_ABOVE_M} m of their fit's LAT, and ${refused} hold the one their source charts to above it without the name${left}`,
          );
        console.log(
          `${within} stations name SKN or CD within ${CHART_ABOVE_M} m of their fit's LAT; ${refused} hold the one their source charts to above it without the name${left}`,
        );
      },
    },
  ],
} satisfies Migration;
