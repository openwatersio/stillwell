// The live Worker's two export endpoints. Save the actual uploads for a Parquet read-back.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { mock } from "node:test";

mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-01-01T00:05Z") });

globalThis.fetch = async (input, init) => {
  const path = new URL(String(input)).pathname;
  const fail = process.env.TEST_EXPORT_FAILURE;
  const errors = fail === "errors" || fail === "interrupt";
  if (path === "/day") {
    const { day, after } = JSON.parse(String(init!.body));
    if (fail === "withheld")
      return Response.json({
        rows: ["coops/9414796", "coops/9447130"].map((id) => [
          id,
          [[1, Date.parse(day), 2, 1, null, null]],
        ]),
        next: null,
      });
    if (day === "2025-12-29") return Response.json({ rows: [], next: null });
    if (errors && day === "2025-12-26" && after) return new Response("page lost", { status: 503 });
    if (fail === "interrupt" && day === "2025-12-30") process.exit(2);
    const station = "eccc/one";
    return Response.json({
      rows: [[station, [[1, Date.parse(day), 2, 1, null, null]]]],
      next: errors && day === "2025-12-26" ? station : null,
    });
  }
  if (path.startsWith("/files/") && init?.method === "PUT") {
    if (fail === "timeout" && path.endsWith("/2025-12-28.parquet"))
      throw new DOMException("upload timed out", "TimeoutError");
    if (errors && path.endsWith("/2025-12-27.parquet"))
      return new Response("upload lost", { status: 503 });
    const file = join(process.env.STILLWELL_STORE!, path.slice("/files/".length));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, init.body as Uint8Array);
    return Response.json({ ok: true });
  }
  throw new Error(`unexpected export request to ${path}`);
};
