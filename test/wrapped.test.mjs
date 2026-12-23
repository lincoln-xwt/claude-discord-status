import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { drawSvg, dueWrapped, makeWrapped, period, summarise } from "../src/wrapped.mjs";
import { dayOf } from "../src/history.mjs";

const at = (month, day, h = 0, m = 0) => new Date(2026, month - 1, day, h, m).getTime(), min = (...a) => at(...a) / 60_000;
const span = (from, n) => Array.from({ length: n }, (_, i) => from + i);

test("periods", () => {
  const days = (kind, now) => { const p = period(kind, now); return [dayOf(p.from), dayOf(p.to), p.words]; };
  assert.deepEqual(days("week", at(12, 23, 9)), ["2026-12-17", "2026-12-23", "in 7 days"]);
  assert.deepEqual(days("last-week", at(12, 28, 9)), ["2026-12-21", "2026-12-27", "last week"]);
  assert.deepEqual(days("last-week", at(12, 27, 9)), ["2026-12-14", "2026-12-20", "last week"]); // a Sunday
  assert.deepEqual(days("last-month", at(3, 1, 9)), ["2026-02-01", "2026-02-28", "in February"]);
  assert.throws(() => period("year"));
});

test("adds up the right days, joins short breaks, and finds the longest run across midnight", () => {
  const range = period("week", at(12, 23, 12));
  const s = summarise({
    minutes: new Set([...span(min(12, 21, 9), 30), ...span(min(12, 21, 23, 30), 25), ...span(min(12, 22, 0, 0), 40), ...span(min(12, 1), 500)]),
    replies: [{ min: min(12, 21, 9), model: "claude-opus-5-6" }, { min: min(12, 21, 10), model: "claude-opus-5-6" }, { min: min(12, 22), model: "claude-haiku-5-5" }],
    asks: [min(12, 21, 9), min(12, 1)],
  }, range);
  assert.equal(s.total, 95);
  assert.deepEqual([s.longest.from, s.longest.to], [min(12, 21, 23, 30), min(12, 22, 0, 39)]);
  assert.equal(dayOf(s.busiest.start), "2026-12-21");
  assert.deepEqual([s.model, Math.round(s.modelShare * 100), s.asks, s.daysWorked], ["Opus 5.6", 67, 1, 2]);
  assert.match(drawSvg(s, range), /worked 1h 35m/);
  assert.equal(summarise({ minutes: new Set(), replies: [], asks: [] }, range), null);
});

test("sends on Monday and on the 1st, from 9am, once", () => {
  assert.equal(dueWrapped(at(12, 21, 8, 59)), null);
  assert.equal(dueWrapped(at(12, 21, 9)).kind, "last-week");
  assert.equal(dueWrapped(at(12, 21, 9), { "last-week": "2026-12-21" }), null);
  assert.equal(dueWrapped(at(12, 22, 9)), null);
  assert.equal(dueWrapped(at(12, 1, 10)).kind, "last-month");
  assert.equal(dueWrapped(at(6, 1, 10), { "last-week": "2026-06-01" }).kind, "last-month"); // a Monday the 1st gets both
});

test("draws a picture from saved sessions, counting only what you asked for", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wrapped-test-")), now = at(12, 23, 12);
  fs.mkdirSync(path.join(dir, "projects", "p"), { recursive: true });
  const line = (type, m, x) => JSON.stringify({ type, timestamp: new Date(at(12, 22, 9, m)).toISOString(), ...x });
  fs.writeFileSync(path.join(dir, "projects", "p", "a.jsonl"), [
    line("user", 0, { origin: { kind: "human" }, message: { content: "hi" } }),
    line("user", 1, { origin: { kind: "task-notification" }, message: { content: "done" } }),
    line("assistant", 2, { message: { id: "1", model: "claude-opus-5-6", content: [] } }),
  ].join("\n"));
  const png = await makeWrapped("week", { now, dir });
  assert.equal(png.subarray(1, 4).toString(), "PNG");
  const { readWork } = await import("../src/worklog.mjs");
  assert.equal((await readWork({ dir })).asks.length, 1);
});
