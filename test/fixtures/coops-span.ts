// Preloaded after coops-verified.ts by test/backfill.test.ts: CO-OPS states a record from 2021 into 2022.
import { source } from "../../src/sources/coops/index.ts";

source.recordSpan = () => ({ first: "2021-12-31T23:00:00.000Z", last: "2022-01-01T00:00:00.000Z" });
