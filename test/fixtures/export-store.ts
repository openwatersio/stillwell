// The live Worker's two export endpoints. Save the actual uploads for a Parquet read-back.
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

globalThis.fetch = async (input, init) => {
  const path = new URL(String(input)).pathname;
  const fail = process.env.TEST_EXPORT_FAILURE;
  if (path === "/day") {
    const { day, after } = JSON.parse(String(init!.body));
    if (day === "2025-12-29") return Response.json({ rows: [], next: null });
    if (fail && day === "2025-12-26" && after) return new Response("page lost", { status: 503 });
    if (fail === "interrupt" && day === "2025-12-30") process.exit(2);
    const station = "eccc/one";
    return Response.json({
      rows: [[station, [[1, Date.parse(day), 2, 1, null, null]]]],
      next: fail && day === "2025-12-26" ? station : null,
    });
  }
  if (path.startsWith("/files/") && init?.method === "PUT") {
    if (fail && path.endsWith("/2025-12-27.parquet"))
      return new Response("upload lost", { status: 503 });
    const file = join(process.env.STILLWELL_STORE!, path.slice("/files/".length));
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, init.body as Uint8Array);
    return Response.json({ ok: true });
  }
  throw new Error(`unexpected export request to ${path}`);
};
