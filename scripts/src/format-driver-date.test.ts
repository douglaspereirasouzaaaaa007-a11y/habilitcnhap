import test from "node:test";
import assert from "node:assert/strict";
import { formatDriverDate } from "../../artifacts/cnh-digital/src/lib/formatDriverDate";

test("document dates use DD/MM/YYYY, including existing sessions and timestamps", () => {
  for (const [input, expected] of [
    ["2036-05-15", "15/05/2036"],
    ["2026-05-17", "17/05/2026"],
    ["2026-05-17T00:00:00.000Z", "17/05/2026"],
    ["2026-05-17T23:59:59-03:00", "17/05/2026"],
    ["17/05/2026", "17/05/2026"],
    ["17-05-2026", "17/05/2026"],
    [" 7/5/2026 ", "07/05/2026"],
    ["2028-02-29", "29/02/2028"],
  ]) assert.equal(formatDriverDate(input), expected);
});

test("missing and impossible dates don't crash or show an incorrect calendar date", () => {
  for (const input of [null, undefined, "", "—", "not a date", "2026-02-29", "2026-04-31", "2026-00-15", "2026-13-15", "2026-05-00"]) {
    assert.equal(formatDriverDate(input), "—");
  }
});
