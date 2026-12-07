import { CHART_ABOVE_M, FIXED_CHARTS } from "../datums.ts";
import { fitLats, readSourceFits, type SourceFits } from "../fit/datum-checks.ts";
import { sources } from "../sources/index.ts";
import type { StoredStation } from "../schema.ts";
import { lastWritten, readRows, readStationList, readTogether } from "../store/parquet.ts";
import {
  checksPath,
  fitDatumsPath,
  fitsPath,
  offsetsPath,
  stationListPath,
  stationsPath,
} from "../store/paths.ts";
import { sameSpans } from "../store/splits.ts";
import type { Migration } from "../jobs/migrations.ts";

/** Rounded as the rule rounds it. */
const round = (m: number) => Math.round(m * 1e4) / 1e4;

/** When a file was last written, or 0 where there's none. */
const writtenOrNone = (path: string) => lastWritten(path).catch(() => 0);

// `chart_datum` is worked out at publish, so the rule for fixed chart surfaces reaches `stations.parquet` at the
// next one. This publishes now, and reads the rule back from `stations.parquet`, `checks.parquet` and each
// source's fits. One publish writes `offsets.parquet`, `checks.parquet` and `stations.parquet` in that order, after
// it reads the fits, and the three are read again while any changes under them, since checks run beside the
// store's publishes. Monthly's fits rewrite a source's fit files in its own group, so a source whose fit files are
// newer than `offsets.parquet` is left out rather than tested against fits publish didn't see; one rewritten
// between publish's read and that write, while publish builds the stations, can't be told, so a station whose
// row gives another LAT than its fit is left out too. A station publish kept on its published epochs, since its
// new ones aren't written yet, was left untested; its epochs differ from its source list's, and it's left out.
export default {
  description:
    "Name a fixed chart datum only where it stands near the LAT of the station's own fit",
  steps: [
    { ingest: "publish" },
    {
      check: `no station names SKN or CD more than ${CHART_ABOVE_M} m above the LAT of its own fit, none that names nothing leaves its source's within that unnamed, each that holds its source's above it unnamed has a chart_datum_above_lat row, each row is of a surface its station doesn't name with the station's offset and its fit's LAT, and some stations name one within the limit and some have a row`,
      async verify(store) {
        const [[offsets], checks, published] = await readTogether(
          [offsetsPath(store), checksPath(store), stationsPath(store)],
          {
            read: async (path) =>
              path === offsetsPath(store)
                ? [{ written: await lastWritten(path) }]
                : path === stationsPath(store)
                  ? (((await readStationList(path)) ?? []) as unknown as Record<string, unknown>[])
                  : readRows(path),
          },
        );
        const before = Number(offsets!.written);
        const stations = published as unknown as StoredStation[];
        const unread = checks!.filter((r) => r.finding === "fits_unread");
        // Publish tested none of such a source's stations.
        if (unread.length)
          throw new Error(
            `publish couldn't read the fits of ${unread.map((r) => String(r.station).split("/")[0]).join(", ")}`,
          );
        const fits = new Map<string, SourceFits>();
        const [newer, waiting]: string[][] = [[], []];
        for (const source of new Set(stations.map((s) => s.source))) {
          const tidal = stations.filter((s) => s.source === source && s.tidal === true);
          if (!tidal.length) continue;
          // A source whose fits can't be read fails the check, as it would leave every station untested.
          const read = await readSourceFits(store, source);
          const written = await Promise.all(
            [fitsPath(store, source), fitDatumsPath(store, source)].map(writtenOrNone),
          );
          if (written.some((t) => t > before)) {
            newer.push(source);
            continue;
          }
          fits.set(source, read);
          const listed = new Map(
            ((await readStationList(stationListPath(store, source))) ?? []).map((s) => [s.id, s]),
          );
          for (const s of tidal) {
            const list = listed.get(s.id);
            if (!list || !sameSpans(s.epochs, list.epochs)) waiting.push(s.id);
          }
        }
        const left = new Set(waiting);
        const lats = fitLats(
          stations.filter((s) => !left.has(s.id)),
          fits,
        );
        const byId = new Map(stations.map((s) => [s.id, s]));
        const offsetsOf = (s: StoredStation): Record<string, number> => ({
          ...s.datums,
          [s.datum]: 0,
        });

        // Each row, against its station and the fit the check reads.
        const rows = new Set<string>();
        const wrong: string[] = [];
        let [rowsChecked, changed, unjudged] = [0, 0, 0];
        for (const row of checks!.filter((r) => r.finding === "chart_datum_above_lat")) {
          const [id, datum] = [String(row.station), String(row.datum)];
          const at = `${id} ${datum}`;
          rows.add(at);
          const s = byId.get(id);
          if (!s) {
            wrong.push(`${at}: stations.parquet lacks the station`);
            continue;
          }
          if (s.chart_datum === datum) wrong.push(`${at}: the station names it`);
          const offset = offsetsOf(s)[datum];
          if (row.offset_m !== offset)
            wrong.push(`${at}: offset_m is ${String(row.offset_m)}, datums has ${String(offset)}`);
          const source = s.datums_source?.[datum] ?? (datum === s.datum ? "source" : undefined);
          if (row.offset_source !== source)
            wrong.push(
              `${at}: offset_source is ${String(row.offset_source)}, datums_source has ${String(source)}`,
            );
          const [lat, above, rms] = [row.fit_offset_m, row.above_m, row.rms_m];
          if (typeof lat !== "number" || typeof offset !== "number" || typeof rms !== "number") {
            wrong.push(`${at}: fit_offset_m, offset_m or rms_m isn't a number`);
            continue;
          }
          if (above !== round(lat - offset) || !(above > CHART_ABOVE_M) || rms > CHART_ABOVE_M)
            wrong.push(`${at}: above_m ${String(above)} with an RMS of ${rms} isn't a refusal`);
          const fit = lats.get(id);
          if (!fit) {
            // Publish found a LAT in the same fits, so the two disagree.
            if (fits.has(s.source) && !left.has(id))
              wrong.push(`${at}: the fits publish read give the station no LAT here`);
            // A newer source's or a left-out station's row can't be judged.
            else unjudged++;
            continue;
          }
          // Publish read another fit than the check reads, as one rewritten while it ran.
          if (fit.lat_m !== lat || fit.rms_m !== rms) {
            changed++;
            left.add(id);
            continue;
          }
          rowsChecked++;
        }

        // Each station, against its fit: the other way.
        let within = 0;
        for (const s of stations) {
          const fit = lats.get(s.id);
          if (left.has(s.id) || !fit || fit.rms_m === null || fit.rms_m > CHART_ABOVE_M) continue;
          const offsets = offsetsOf(s);
          const charts = sources[s.source]?.metadata.chart_datum;
          for (const surface of FIXED_CHARTS) {
            const offset = offsets[surface];
            if (offset === undefined) continue;
            const above = round(fit.lat_m - offset);
            if (s.chart_datum === surface) {
              if (above > CHART_ABOVE_M)
                wrong.push(`${s.id} names ${surface}, ${above} m above its fit's LAT`);
              within++;
            } else if (charts !== surface || s.chart_datum !== null) continue;
            // A station that names nothing would name its source's surface, unless publish refused it.
            else if (above <= CHART_ABOVE_M)
              wrong.push(`${s.id} doesn't name ${surface}, ${above} m above its fit's LAT`);
            else if (!rows.has(`${s.id} ${surface}`))
              wrong.push(`${s.id} holds ${surface} ${above} m above its fit's LAT with no row`);
          }
        }
        if (wrong.length)
          throw new Error(
            `${wrong.length} problems with chart datums, such as: ${wrong.slice(0, 5).join("; ")}`,
          );
        const notes = [
          newer.length && `left out ${newer.join(", ")}, refitted since`,
          waiting.length && `left out ${waiting.length} stations waiting for their new epochs`,
          changed && `left out ${changed} stations whose fit changed while publish ran`,
          unjudged &&
            `left out ${unjudged} chart_datum_above_lat rows whose station has no LAT from the fits read here`,
        ].filter(Boolean);
        const said = `${within} stations name SKN or CD within ${CHART_ABOVE_M} m of their fit's LAT, and ${rowsChecked} chart_datum_above_lat rows hold a refusal${notes.length ? `; ${notes.join("; ")}` : ""}`;
        // A read that came back short would pass the loops above with nothing in them.
        if (!within || !rowsChecked) throw new Error(said);
        console.log(said);
      },
    },
  ],
} satisfies Migration;
